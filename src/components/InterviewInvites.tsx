// Invited interviews on the dashboard.
//
// Matched server-side by the signed-in account email, so an invite
// appears here as soon as the organiser creates it, without the
// invitee hunting for the email link. Refreshes on mount, every
// 15 seconds, and whenever the tab regains focus, so a new invite
// shows up near instantly while the dashboard is open.
//
// Enter Interview opens the pre-room (camera and mic check, time
// choice, consent), then the room. Practice first opens the
// practice room, which never joins the real interview.
import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, ListChecks, Play } from 'lucide-react';
import { giinApi } from '../supabaseClient';

interface InterviewInvite {
  interviewId: string;
  token: string;
  role: 'candidate' | 'interviewer' | 'lead';
  title: string;
  roleTitle: string;
  durationMinutes: number;
  scheduledAt: string | null;
  status: string;
  hostName: string;
  companyName: string;
}

export const InterviewInvites: React.FC = () => {
  const [invites, setInvites] = useState<InterviewInvite[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const accessToken = await giinApi.interviewSessionToken();
      if (!accessToken) return;
      const res: any = await giinApi.interviewPost('for-me', { accessToken });
      setInvites(Array.isArray(res.invites) ? res.invites : []);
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
    const onFocus = () => { void load(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  if (loading || invites.length === 0) return null;

  const enter = (invite: InterviewInvite) => {
    window.location.hash = `#/join?interview=${invite.interviewId}&token=${invite.token}`;
  };
  const practice = (invite: InterviewInvite) => {
    window.location.hash = `#/interview-practice?interview=${invite.interviewId}&token=${invite.token}`;
  };

  return (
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
        {invites.length === 1 ? 'You are invited to an interview' : `You are invited to ${invites.length} interviews`}
      </h3>
      {invites.map((invite) => {
        const when = invite.scheduledAt ? new Date(invite.scheduledAt) : null;
        const live = invite.status === 'live';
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
                {when ? when.toLocaleString() : 'Time to be confirmed'}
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
        Enter Interview opens the pre-room first: check camera and microphone, choose your time if options were offered, then join the room.
      </span>
    </section>
  );
};
