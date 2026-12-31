// Invited interviews on the dashboard.
//
// Matched server-side by the signed-in account email, so an invite
// appears here as soon as the organiser creates it, without the
// invitee hunting for the email link. Refreshes on mount, every
// 15 seconds, and whenever the tab regains focus, so a new invite
// shows up near instantly while the dashboard is open.
//
// Active card: upcoming and currently live interviews only, plus
// any with a future time choice option still open. Once an
// interview has ended, been completed, cancelled or expired, or
// its whole window has passed, it leaves the active card at once
// and appears under Past interviews only, with no Enter Interview
// action (Suku live defect, 31 Dec 2026: expired invites from
// 30 Nov and 17 Dec still popped up as active). The same window
// rule runs here and on the server, so the card stays correct
// even against an older server response.
//
// Enter Interview opens the pre-room (camera and mic check, time
// choice, consent), then the room. Practice first opens the
// practice room, which never joins the real interview.
import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, ListChecks, Play, X } from 'lucide-react';
import { giinApi } from '../supabaseClient';
import {
  classifyInvite,
  compareActiveInvites,
  pastReasonLabel,
  type InviteClassification,
} from '../utils/interviewInviteWindow';
import { formatMeetingTime } from '../utils/meetingTime';

interface InterviewInvite {
  interviewId: string;
  token?: string;
  role: 'candidate' | 'interviewer' | 'lead';
  title: string;
  roleTitle: string;
  durationMinutes: number;
  scheduledAt: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  createdAt?: string | null;
  status: string;
  hostName: string;
  companyName: string;
  phase?: string;
  nextSlotAt?: string | null;
  slotAts?: string[];
  pastReason?: string | null;
}

const DISMISSED_KEY = 'giinmeet_dismissed_past_invites_v1';

function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const InterviewInvites: React.FC = () => {
  const [invites, setInvites] = useState<InterviewInvite[]>([]);
  const [past, setPast] = useState<InterviewInvite[]>([]);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed());
  const [loading, setLoading] = useState(true);
  // Re-render on a timer so an invite leaves the active card the
  // moment its window passes, even between server refreshes.
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const accessToken = await giinApi.interviewSessionToken();
      if (!accessToken) return;
      const res: any = await giinApi.interviewPost('for-me', { accessToken });
      setInvites(Array.isArray(res.invites) ? res.invites : []);
      setPast(Array.isArray(res.past) ? res.past : []);
    } catch (e) {
      // No invites panel is better than a broken dashboard: the
      // email link still works exactly as before.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 15000);
    const tick = window.setInterval(() => setTick((t) => t + 1), 30000);
    const onFocus = () => { void load(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(tick);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  const dismiss = (invite: InterviewInvite) => {
    const key = `${invite.interviewId}-${invite.role}`;
    setDismissed((prev) => {
      const next = Array.from(new Set([...prev, key])).slice(-100);
      try {
        window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
      } catch {
        // Dismiss still applies for this visit.
      }
      return next;
    });
  };

  if (loading) return null;

  const nowMs = Date.now();
  const classify = (invite: InterviewInvite): InviteClassification =>
    classifyInvite({
      status: invite.status,
      scheduledAt: invite.scheduledAt,
      durationMinutes: invite.durationMinutes,
      startedAt: invite.startedAt,
      endedAt: invite.endedAt,
      createdAt: invite.createdAt,
      slotAts: invite.slotAts,
    }, nowMs);

  // Defence in depth: re-check every active invite here, so an
  // expired invite can never render with an Enter button even if
  // the server response is stale. Anything reclassified as past
  // joins history without its token ever being used.
  const checked = invites.map((invite) => ({ invite, window: classify(invite) }));
  const active = checked
    .filter(({ window }) => window.phase !== 'past')
    .sort((a, b) => compareActiveInvites(a.window, b.window));
  const movedToPast = checked
    .filter(({ window }) => window.phase === 'past')
    .map(({ invite, window }) => ({ ...invite, token: undefined, pastReason: window.pastReason }));
  const pastSeen = new Set<string>();
  const pastList = [...movedToPast, ...past]
    .filter((invite) => {
      const key = `${invite.interviewId}-${invite.role}`;
      if (pastSeen.has(key) || dismissed.includes(key)) return false;
      pastSeen.add(key);
      return true;
    })
    .sort((a, b) => String(b.scheduledAt || '').localeCompare(String(a.scheduledAt || '')));

  if (active.length === 0 && pastList.length === 0) return null;

  const enter = (invite: InterviewInvite) => {
    if (!invite.token) return;
    window.location.hash = `#/join?interview=${invite.interviewId}&token=${invite.token}`;
  };
  const practice = (invite: InterviewInvite) => {
    if (!invite.token) return;
    window.location.hash = `#/interview-practice?interview=${invite.interviewId}&token=${invite.token}`;
  };

  const whenLabel = (invite: InterviewInvite, window: InviteClassification) => {
    if (window.nextSlotAt) {
      return `Choose your time, next option ${formatMeetingTime(window.nextSlotAt)}`;
    }
    if (invite.scheduledAt) return formatMeetingTime(invite.scheduledAt);
    return 'Time to be confirmed';
  };

  return (
    <>
      {active.length > 0 && (
        <section
          aria-label="Interviews you are invited to"
          style={{
            border: '2px solid var(--color-accent, #FABD02)',
            borderRadius: '16px',
            padding: '1rem 1.1rem',
            marginBottom: '1.25rem',
            backgroundColor: 'var(--bg-card)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.85rem',
          }}
        >
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ListChecks size={20} color="#10B981" />
            {active.length === 1 ? 'You are invited to an interview' : `You are invited to ${active.length} interviews`}
          </h3>
          {active.map(({ invite, window }) => {
            const live = window.phase === 'live';
            return (
              <div
                key={`${invite.interviewId}-${invite.role}`}
                style={{
                  display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'center',
                  border: '1px solid var(--border-color)', borderRadius: '12px', padding: '0.9rem 1rem',
                }}
              >
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-main)' }}>
                    {invite.roleTitle || invite.title}
                    {live && (
                      <span style={{ marginLeft: '0.55rem', backgroundColor: '#EF4444', color: '#FFFFFF', fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', verticalAlign: '2px' }}>
                        LIVE NOW
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.86rem', color: 'var(--text-muted)', lineHeight: 1.55, marginTop: '0.2rem' }}>
                    {invite.title}
                    {invite.companyName ? `, ${invite.companyName}` : ''}
                    {invite.hostName ? `, hosted by ${invite.hostName}` : ''}
                    <br />
                    <Calendar size={13} style={{ verticalAlign: '-2px' }} />{' '}
                    {whenLabel(invite, window)}
                    {invite.durationMinutes ? `, ${invite.durationMinutes} minutes` : ''}
                    {invite.role !== 'candidate' ? ', you are on the panel' : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                  {invite.role === 'candidate' && (
                    <button
                      type="button"
                      onClick={() => practice(invite)}
                      className="premium-btn premium-btn-secondary"
                      style={{ height: '44px', padding: '0 1rem', fontWeight: 700 }}
                    >
                      Practice first
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => enter(invite)}
                    className="premium-btn premium-btn-primary"
                    style={{ height: '44px', padding: '0 1.25rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
                  >
                    <Play size={16} /> Enter Interview
                  </button>
                </div>
              </div>
            );
          })}
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Enter Interview opens the pre-room first: check camera and microphone, choose your time if options were offered, then join the room. Times show your local timezone.
          </span>
        </section>
      )}
      {pastList.length > 0 && (
        <details
          style={{
            border: '1px solid var(--border-color)',
            borderRadius: '16px',
            padding: '0.85rem 1.1rem',
            marginBottom: '1.25rem',
            backgroundColor: 'var(--bg-card)',
          }}
        >
          <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-main)' }}>
            Past interviews ({pastList.length})
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.85rem' }}>
            {pastList.map((invite) => (
              <div
                key={`${invite.interviewId}-${invite.role}`}
                style={{
                  display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center',
                  border: '1px solid var(--border-color)', borderRadius: '12px', padding: '0.75rem 0.9rem',
                }}
              >
                <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-main)' }}>
                    {invite.roleTitle || invite.title}
                    <span style={{ marginLeft: '0.55rem', backgroundColor: 'var(--border-color)', color: 'var(--text-main)', fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', verticalAlign: '2px' }}>
                      {pastReasonLabel((invite.pastReason as any) || null).toUpperCase()}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.5, marginTop: '0.15rem' }}>
                    {invite.title}
                    {invite.companyName ? `, ${invite.companyName}` : ''}
                    <br />
                    <Calendar size={13} style={{ verticalAlign: '-2px' }} />{' '}
                    {invite.scheduledAt ? formatMeetingTime(invite.scheduledAt) : 'Time was to be confirmed'}
                    {invite.role !== 'candidate' ? ', you were on the panel' : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(invite)}
                  aria-label="Dismiss past interview"
                  className="premium-btn premium-btn-secondary"
                  style={{ height: '40px', padding: '0 0.85rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <X size={15} /> Dismiss
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
};
