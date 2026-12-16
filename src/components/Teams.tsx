import React, { useState, useEffect, useCallback } from 'react';
import { Users, Plus, Trash2, LogOut, Clock, Play, CheckCircle2, UserPlus, AlertCircle, RefreshCw, Calendar, Link2, Copy, Check, History, ClipboardList } from 'lucide-react';
import { giinApi, generateMeetingPasscode, probeTeamsSupport, TEAMS_NOT_SET_UP_MESSAGE, buildJoinLink } from '../supabaseClient';
import type { Team, TeamMember, TeamSettings } from '../supabaseClient';
import { TIER_MAX_DURATION_MINUTES, clampDurationToTier, type PlanTier } from '../utils/tiers';
import { AssignmentsPanel } from './AssignmentsPanel';
import { t } from '../i18n';

// Phase 3 (Feature 3) — Team workspaces.
// A team is a shared space: members, its own meetings, and shared
// settings. This view is the whole surface: create a team, add /
// remove members, leave or delete a team, change its shared settings,
// and schedule / join the team's meetings. The meetings themselves
// use the existing meeting engine (same LiveKit room, same waiting
// room / passcode rules) — nothing about the call is rebuilt here.
//
// Honesty rules, same as the rest of the app:
//  - A member must have a GiinMeet account: adding an email with no
//    account fails with a plain message, it never pretends it worked.
//  - Until giinmeet_phase3_teams.sql runs, this view says so plainly
//    and every team action refuses — nothing is faked locally.
//  - Only a team admin sees the member / settings controls; a plain
//    member sees the team, its meetings, and Leave. The server (RLS
//    + the token / admit routes) is the real boundary — these
//    controls are just the honest face of it.

interface TeamsProps {
  user: { id: string; email: string; name: string; domain: string } | null;
  onStartMeeting: (title?: string, dmThreadId?: string, isVideo?: boolean, existingMeetingId?: string, requireWaitingRoom?: boolean, passcode?: string | null) => void;
  // Returns true when the team meeting was scheduled (App's
  // handleAddMeeting already alerts on failure, so false means "the
  // caller already told the user").
  onScheduleTeamMeeting: (teamId: string, teamName: string, meeting: { title: string; time: string; duration: string; requireWaitingRoom?: boolean; passcode?: string | null }) => Promise<boolean>;
  // Host's plan tier — caps the duration choices. Optional: 'free'.
  planTier?: PlanTier;
}

export const Teams: React.FC<TeamsProps> = ({ user, onStartMeeting, onScheduleTeamMeeting, planTier = 'free' }) => {
  // Duration choices for a team default, capped by the admin's tier.
  // Values stay the historic display strings so settings saved before
  // tiers existed keep matching the select.
  const TEAM_DURATION_OPTIONS: { value: string; maxMinutes: number }[] = [
    { value: '30 minutes', maxMinutes: 30 },
    { value: '40m limit', maxMinutes: 40 },
    { value: '60 minutes', maxMinutes: 60 },
    { value: '90 minutes', maxMinutes: 90 },
    { value: '2 hours', maxMinutes: 120 },
    { value: '4 hours', maxMinutes: 240 },
    { value: '8 hours', maxMinutes: 480 },
    { value: 'up to 24h', maxMinutes: 1440 },
  ];
  const durationOptions = TEAM_DURATION_OPTIONS.filter((o) => o.maxMinutes <= TIER_MAX_DURATION_MINUTES[planTier]).map((o) => o.value);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [showAssignments, setShowAssignments] = useState(false);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [settings, setSettings] = useState<TeamSettings | null>(null);
  const [teamMeetings, setTeamMeetings] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  // Phase D (44): team branding drafts + the one-tap team room.
  const [brandLogoUrl, setBrandLogoUrl] = useState('');
  const [brandAccent, setBrandAccent] = useState('#3B82F6');
  const [roomBusy, setRoomBusy] = useState(false);

  // Phase 7 (E8), persistent team room: the permanent link and the
  // room history (chat + files) outside a live meeting. The room is
  // one meeting row that never gets scheduled and never ends on a
  // timetable; its meeting id is the permanent address, so the link
  // is the same every day. Chat and files already persist in the
  // meeting (messages table, thread_id is the meeting id); the
  // saved-chat route reads them back here, so nothing is rebuilt.
  const [roomMeetingId, setRoomMeetingId] = useState<string | null>(null);
  const [roomLinkCopied, setRoomLinkCopied] = useState(false);
  const [roomHistory, setRoomHistory] = useState<{ senderName: string; text: string; createdAt: string }[] | null>(null);
  const [roomHistoryBusy, setRoomHistoryBusy] = useState(false);
  const [roomHistoryError, setRoomHistoryError] = useState<string | null>(null);


  const [createName, setCreateName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedTime, setSchedTime] = useState('');
  const [schedPasscodeEnabled, setSchedPasscodeEnabled] = useState(true);
  const [schedPasscode, setSchedPasscode] = useState('');

  const selectedTeam = teams.find((t) => t.id === selectedTeamId) || null;

  // The room meeting id arrives with the team (teams.room_meeting_id):
  // prefill it so the permanent link shows without opening the room.
  useEffect(() => {
    setRoomMeetingId(selectedTeam?.room_meeting_id || null);
    setRoomHistory(null);
    setRoomHistoryError(null);
    setRoomLinkCopied(false);
  }, [selectedTeam?.id]);
  const isAdmin = selectedTeam?.myRole === 'admin';
  const isCreator = !!user && !!selectedTeam && selectedTeam.created_by === user.id;
  const canSchedule = !!selectedTeam && (settings?.who_can_start !== 'admin_only' || isAdmin);

  const loadTeams = useCallback(async () => {
    const list = await giinApi.getMyTeams();
    setTeams(list);
    if (list.length > 0 && !list.some((t) => t.id === selectedTeamId)) {
      setSelectedTeamId(list[0].id);
    } else if (list.length === 0) {
      setSelectedTeamId(null);
    }
    return list;
  }, [selectedTeamId]);

  // Phase D (44): open the team's persistent room in one tap.
  const openTeamRoom = async () => {
    if (!selectedTeam || roomBusy) return;
    setRoomBusy(true);
    setNotice(null);
    try {
      const room = await giinApi.getOrCreateTeamRoom(selectedTeam.id);
      setRoomMeetingId(room.meetingId);
      onStartMeeting(room.title, undefined, true, room.meetingId);
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || 'Could not open the team room.' });
    } finally {
      setRoomBusy(false);
    }
  };

  // Phase 7 (E8): copy the room's permanent link. The room is
  // created first when it does not exist yet, so the link is always
  // real, never a guess.
  const copyRoomLink = async () => {
    if (!selectedTeam || roomBusy) return;
    setRoomBusy(true);
    setNotice(null);
    try {
      const meetingId = roomMeetingId || (await giinApi.getOrCreateTeamRoom(selectedTeam.id)).meetingId;
      setRoomMeetingId(meetingId);
      const link = buildJoinLink(meetingId);
      try {
        await navigator.clipboard.writeText(link);
      } catch (e) {
        const el = document.createElement('textarea');
        el.value = link;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setRoomLinkCopied(true);
      window.setTimeout(() => setRoomLinkCopied(false), 3000);
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || 'Could not copy the room link.' });
    } finally {
      setRoomBusy(false);
    }
  };

  // Phase 7 (E8): load the room's saved chat (and its shared files,
  // which are chat messages starting with the paperclip mark). The
  // route answers NOT_CONFIGURED until giinmeet_phase4_chat.sql runs;
  // the panel says so instead of showing an empty history.
  const loadRoomHistory = async () => {
    if (!roomMeetingId || roomHistoryBusy) return;
    setRoomHistoryBusy(true);
    setRoomHistoryError(null);
    try {
      const data: any = await giinApi.getSavedChat(roomMeetingId);
      if (!data || data.ok === false) {
        setRoomHistoryError(data?.message || data?.reason || 'Could not load the room history.');
        setRoomHistory(null);
      } else {
        setRoomHistory((data.messages || []) as { senderName: string; text: string; createdAt: string }[]);
      }
    } catch (e: any) {
      setRoomHistoryError(e?.message || 'Could not load the room history.');
      setRoomHistory(null);
    } finally {
      setRoomHistoryBusy(false);
    }
  };

  const saveTeamBrand = async () => {
    if (!selectedTeam) return;
    setBusy(true);
    setNotice(null);
    try {
      await giinApi.updateTeamBrand(selectedTeam.id, {
        logoUrl: brandLogoUrl.trim() || null,
        accentColor: brandAccent.trim() || undefined,
      });
      await loadTeams();
      setNotice({ kind: 'ok', text: t('team.team_brand_saved_the_waiting') });
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || 'Could not save the team brand.' });
    } finally {
      setBusy(false);
    }
  };

  const loadTeamDetail = useCallback(async (teamId: string) => {
    const [mem, set, meets] = await Promise.all([
      giinApi.getTeamMembers(teamId),
      giinApi.getTeamSettings(teamId),
      giinApi.getMeetingsForTeam(teamId),
    ]);
    setMembers(mem);
    setSettings(set);
    setTeamMeetings(meets);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const ok = await probeTeamsSupport();
      if (cancelled) return;
      setSupported(ok);
      if (ok) {
        await loadTeams();
        if (user?.domain) {
          try { setContacts((await giinApi.getContacts(user.domain)) || []); } catch (e) { /* contacts are a convenience, not a dependency */ }
        }
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedTeamId) void loadTeamDetail(selectedTeamId);
    else { setMembers([]); setSettings(null); setTeamMeetings([]); }
  }, [selectedTeamId, loadTeamDetail]);

  useEffect(() => {
    setBrandLogoUrl(selectedTeam?.logo_url || '');
    setBrandAccent(selectedTeam?.accent_color || '#3B82F6');
  }, [selectedTeamId, selectedTeam?.logo_url, selectedTeam?.accent_color]);

  const fail = (e: any, fallback: string) => {
    setNotice({ kind: 'error', text: e?.message || fallback });
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const team = await giinApi.createTeam(createName.trim());
      setCreateName('');
      const list = await loadTeams();
      setSelectedTeamId(team.id);
      if (!list.some((t) => t.id === team.id)) setTeams((prev) => [...prev, team]);
      setNotice({ kind: 'ok', text: t('team.team_created_you_are_its', { v1: team.name }) });
    } catch (err: any) {
      fail(err, 'Could not create the team.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeam || !addEmail.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const added = await giinApi.addTeamMember(selectedTeam.id, addEmail.trim());
      setAddEmail('');
      await loadTeamDetail(selectedTeam.id);
      setNotice({ kind: 'ok', text: t('team.member_joined', { v1: added.name || added.email || '', v2: selectedTeam.name }) });
    } catch (err: any) {
      fail(err, 'Could not add the member.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = async (m: TeamMember) => {
    if (!selectedTeam) return;
    if (!window.confirm(t('team.remove_from_they_will_no', { v1: m.name || m.email || '', v2: selectedTeam.name }))) return;
    setBusy(true);
    setNotice(null);
    try {
      await giinApi.removeTeamMember(selectedTeam.id, m.user_id);
      await loadTeamDetail(selectedTeam.id);
      setNotice({ kind: 'ok', text: t('team.was_removed_from_the_team', { v1: m.name || m.email || '' }) });
    } catch (err: any) {
      fail(err, 'Could not remove the member.');
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    if (!selectedTeam) return;
    if (!window.confirm(t('team.leave_you_will_no_longer', { v1: selectedTeam.name }))) return;
    setBusy(true);
    setNotice(null);
    try {
      await giinApi.leaveTeam(selectedTeam.id);
      setNotice({ kind: 'ok', text: t('team.you_left', { v1: selectedTeam.name }) });
      setSelectedTeamId(null);
      await loadTeams();
    } catch (err: any) {
      fail(err, 'Could not leave the team.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTeam = async () => {
    if (!selectedTeam) return;
    if (!window.confirm(t('team.delete_for_everyone_its_members', { v1: selectedTeam.name }))) return;
    setBusy(true);
    setNotice(null);
    try {
      await giinApi.deleteTeam(selectedTeam.id);
      setNotice({ kind: 'ok', text: t('team.team_deleted', { v1: selectedTeam.name }) });
      setSelectedTeamId(null);
      await loadTeams();
    } catch (err: any) {
      fail(err, 'Could not delete the team.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (patch: Partial<Pick<TeamSettings, 'who_can_start' | 'default_require_waiting_room' | 'default_duration'>>) => {
    if (!selectedTeam) return;
    setBusy(true);
    setNotice(null);
    try {
      const next = await giinApi.updateTeamSettings(selectedTeam.id, patch);
      setSettings(next);
      setNotice({ kind: 'ok', text: t('team.team_settings_saved_they_apply') });
    } catch (err: any) {
      fail(err, 'Could not save the team settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleScheduleTeamMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeam || !schedTitle.trim() || !schedTime) return;
    setBusy(true);
    setNotice(null);
    try {
      const ok = await onScheduleTeamMeeting(selectedTeam.id, selectedTeam.name, {
        title: schedTitle.trim(),
        time: new Date(schedTime).toISOString(),
        duration: clampDurationToTier(settings?.default_duration || '40m limit', planTier),
        requireWaitingRoom: settings?.default_require_waiting_room ?? true,
        passcode: schedPasscodeEnabled ? (schedPasscode || generateMeetingPasscode()) : null,
      });
      if (ok) {
        setSchedTitle('');
        setSchedTime('');
        setSchedPasscode('');
        await loadTeamDetail(selectedTeam.id);
        setNotice({ kind: 'ok', text: t('team.team_meeting_scheduled_every_member', { v1: selectedTeam.name }) });
      }
    } catch (err: any) {
      fail(err, 'Could not schedule the team meeting.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="dashboard-container" style={{ flex: 1, padding: '1.5rem' }}>
        <p style={{ color: 'var(--text-muted)' }}>{t('team.loading_your_teams')}</p>
      </div>
    );
  }

  return (
    <div className="dashboard-container" style={{ animation: 'slide-in var(--transition-normal)', flex: 1, overflowY: 'auto', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div>
        <h2 style={{ fontSize: '1.5rem', fontFamily: 'var(--font-heading)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Users size={22} /> {t('team.team_workspaces')}
        </h2>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
          {t('team.shared_spaces_for_a_team')}
        </p>
      </div>

      {supported === false && (
        <div className="glass-panel" style={{ padding: '1rem 1.25rem', border: '1px solid rgba(250, 189, 2, 0.4)', backgroundColor: 'rgba(250, 189, 2, 0.08)' }}>
          <p style={{ fontSize: '0.9rem', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <AlertCircle size={16} color="var(--color-accent)" /> {TEAMS_NOT_SET_UP_MESSAGE}
          </p>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
            {t('team.the_teams_view_is_ready')}
          </p>
        </div>
      )}

      {notice && (
        <div className="glass-panel" style={{ padding: '0.85rem 1.25rem', border: `1px solid ${notice.kind === 'error' ? 'rgba(239, 68, 68, 0.5)' : 'rgba(16, 185, 129, 0.5)'}`, backgroundColor: notice.kind === 'error' ? 'rgba(239, 68, 68, 0.08)' : 'rgba(16, 185, 129, 0.08)' }}>
          <p style={{ fontSize: '0.9rem' }}>{notice.text}</p>
        </div>
      )}

      {/* Create a team */}
      <div className="glass-panel" style={{ padding: '1.25rem' }}>
        <h3 style={{ fontSize: '1.05rem', marginBottom: '0.75rem' }}>{t('team.create_a_team')}</h3>
        <form onSubmit={handleCreateTeam} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input
            className="premium-input"
            placeholder={t('team.team_name_e_g_giin')}
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            disabled={supported === false || busy}
            style={{ flex: 1, minWidth: '220px', height: '44px' }}
          />
          <button type="submit" className="premium-btn premium-btn-primary" disabled={supported === false || busy || !createName.trim()} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Plus size={16} /> {t('team.create_team')}
          </button>
        </form>
        <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>{t('team.you_become_the_teams_admin')}</p>
      </div>

      {supported !== false && teams.length === 0 && (
        <div className="glass-panel" style={{ padding: '1.25rem' }}>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>{t('team.you_are_not_in_any')}</p>
        </div>
      )}

      {teams.length > 0 && (
        <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* Team list */}
          <div className="glass-panel" style={{ padding: '1.25rem', flex: '0 0 280px', minWidth: '240px' }}>
            <h3 style={{ fontSize: '1.05rem', marginBottom: '0.75rem' }}>Your teams ({teams.length})</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {teams.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTeamId(t.id)}
                  className="premium-btn premium-btn-secondary"
                  style={{
                    justifyContent: 'flex-start', textAlign: 'left', padding: '0.6rem 0.85rem', fontSize: '0.9rem',
                    backgroundColor: t.id === selectedTeamId ? 'var(--color-secondary)' : undefined,
                    color: t.id === selectedTeamId ? 'white' : undefined,
                  }}
                >
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</span>
                  <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>{t.myRole === 'admin' ? 'Admin' : 'Member'}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Selected team detail */}
          {selectedTeam && (
            <div style={{ flex: 1, minWidth: '300px', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div className="glass-panel" style={{ padding: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <h3 style={{ fontSize: '1.15rem' }}>{selectedTeam.name}</h3>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }} disabled={busy} onClick={() => void loadTeamDetail(selectedTeam.id)}>
                      <RefreshCw size={14} /> {t('team.refresh')}
                    </button>
                    {!isCreator && (
                      <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }} disabled={busy} onClick={() => void handleLeave()}>
                        <LogOut size={14} /> {t('team.leave_team')}
                      </button>
                    )}
                    {isCreator && (
                      <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', color: '#FCA5A5' }} disabled={busy} onClick={() => void handleDeleteTeam()}>
                        <Trash2 size={14} /> {t('team.delete_team')}
                      </button>
                    )}
                  </div>
                </div>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                  You are {isAdmin ? 'an admin' : 'a member'} of this team{isCreator ? ' (you created it)' : ''}. {members.length} member{members.length === 1 ? '' : 's'}.
                </p>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem', alignItems: 'center' }}>
                  {selectedTeam.logo_url && (
                    <img src={selectedTeam.logo_url} alt={`${selectedTeam.name} logo`} style={{ width: '32px', height: '32px', objectFit: 'contain', borderRadius: '6px' }} />
                  )}
                  <button
                    type="button"
                    className="premium-btn premium-btn-primary"
                    style={{ padding: '0.55rem 1rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                    disabled={busy || roomBusy}
                    onClick={() => void openTeamRoom()}
                    title={t('team.join_the_teams_own_room')}
                  >
                    <Play size={15} /> {roomBusy ? 'Opening room...' : 'Open team room'}
                  </button>
                  <button
                    type="button"
                    className="premium-btn premium-btn-secondary"
                    style={{ padding: '0.55rem 1rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                    onClick={() => setShowAssignments(true)}
                  >
                    <ClipboardList size={15} /> {t('assign.title')}
                  </button>
                  {showAssignments && selectedTeam && (
                    <div className="solid-mode-panel" style={{ position: 'fixed', inset: 0, zIndex: 300, overflowY: 'auto' }}>
                      <AssignmentsPanel initialClass={selectedTeam.name} onClose={() => setShowAssignments(false)} />
                    </div>
                  )}
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('team.one_tap_the_whole_team')}</span>
                </div>
                {notice && (
                  <p style={{ fontSize: '0.85rem', marginTop: '0.75rem', color: notice.kind === 'error' ? '#FCA5A5' : '#6EE7B7' }}>{notice.text}</p>
                )}

                {/* Phase 7 (E8), persistent team room: permanent link + history. */}
                <div style={{ marginTop: '1rem', padding: '0.9rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)' }}>
                  <h4 style={{ fontSize: '0.95rem', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <Link2 size={15} /> {t('team.room_permanent_link')}
                  </h4>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 0.6rem' }}>{t('team.room_always_open')}</p>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      readOnly
                      className="premium-input"
                      aria-label={t('team.room_permanent_link')}
                      value={roomMeetingId ? buildJoinLink(roomMeetingId) : ''}
                      placeholder={t('team.room_link_placeholder')}
                      style={{ flex: 1, minWidth: '220px', height: '40px', fontSize: '0.8rem' }}
                    />
                    <button
                      type="button"
                      className="premium-btn premium-btn-secondary"
                      disabled={roomBusy}
                      onClick={() => void copyRoomLink()}
                      style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      {roomLinkCopied ? <Check size={14} /> : <Copy size={14} />}
                      {roomLinkCopied ? t('team.room_link_copied') : t('team.copy_room_link')}
                    </button>
                  </div>

                  <h4 style={{ fontSize: '0.95rem', marginTop: '1rem', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <History size={15} /> {t('team.room_history')}
                  </h4>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 0.6rem' }}>{t('team.room_history_hint')}</p>
                  <button
                    type="button"
                    className="premium-btn premium-btn-secondary"
                    disabled={!roomMeetingId || roomHistoryBusy}
                    onClick={() => void loadRoomHistory()}
                    style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
                  >
                    {roomHistoryBusy ? t('common.loading') : t('team.load_room_history')}
                  </button>
                  {!roomMeetingId && (
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>{t('team.room_link_placeholder')}</p>
                  )}
                  {roomHistoryError && (
                    <p role="alert" style={{ fontSize: '0.85rem', color: '#FCA5A5', marginTop: '0.5rem' }}>{roomHistoryError}</p>
                  )}
                  {roomHistory !== null && roomHistory.length === 0 && (
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>{t('team.no_room_history_yet')}</p>
                  )}
                  {roomHistory !== null && roomHistory.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem', maxHeight: '260px', overflowY: 'auto' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                        {t('team.room_files')} ({roomHistory.filter((m) => (m.text || '').startsWith('\u{1F4CE}')).length})
                      </span>
                      {roomHistory.filter((m) => (m.text || '').startsWith('\u{1F4CE}')).map((m, i) => (
                        <div key={`f-${i}`} style={{ fontSize: '0.85rem', padding: '0.5rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                          <span style={{ fontWeight: 600 }}>{m.senderName}</span>
                          {m.createdAt && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> &bull; {new Date(m.createdAt).toLocaleString()}</span>}
                          <div style={{ overflowWrap: 'anywhere' }}>{m.text}</div>
                        </div>
                      ))}
                      <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                        {t('team.room_chat_history')} ({roomHistory.length})
                      </span>
                      {roomHistory.map((m, i) => (
                        <div key={`m-${i}`} style={{ fontSize: '0.85rem', padding: '0.5rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)' }}>
                          <span style={{ fontWeight: 600 }}>{m.senderName}</span>
                          {m.createdAt && <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> &bull; {new Date(m.createdAt).toLocaleString()}</span>}
                          <div style={{ overflowWrap: 'anywhere' }}>{m.text}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Members */}
                <h4 style={{ fontSize: '0.95rem', marginTop: '1.25rem', marginBottom: '0.5rem' }}>{t('team.members')}</h4>
                {members.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('team.no_members_loaded')}</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {members.map((m) => (
                      <div key={m.user_id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '0.9rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name || m.email || m.user_id}</div>
                          {m.email && m.name && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{m.email}</div>}
                        </div>
                        <span className={`badge ${m.role === 'admin' ? 'badge-premium' : 'badge-info'}`}>{m.role === 'admin' ? 'Admin' : 'Member'}</span>
                        {isAdmin && user?.id !== m.user_id && selectedTeam.created_by !== m.user_id && (
                          <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.35rem 0.6rem', fontSize: '0.75rem' }} disabled={busy} onClick={() => void handleRemoveMember(m)} title={t('team.remove_from_the_team', { v1: m.name || m.email || '' })}>
                            {t('team.remove')}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Add member (admin only) */}
                {isAdmin && (
                  <form onSubmit={handleAddMember} style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <label style={{ fontSize: '0.8rem', fontWeight: 600 }}>{t('team.add_a_member_by_email')}</label>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <input
                        className="premium-input"
                        type="email"
                        placeholder="teammate@example.com"
                        value={addEmail}
                        onChange={(e) => setAddEmail(e.target.value)}
                        disabled={busy}
                        style={{ flex: 1, minWidth: '220px', height: '44px' }}
                      />
                      <button type="submit" className="premium-btn premium-btn-primary" disabled={busy || !addEmail.trim()} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <UserPlus size={16} /> {t('team.add_member')}
                      </button>
                    </div>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      They must already have a GiinMeet account, if the email has no account, you will be told so instead of the invite vanishing.
                      {contacts.length > 0 && ' Or pick a contact:'}
                    </p>
                    {contacts.length > 0 && (
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        {contacts.filter((c: any) => c.email && !members.some((m) => m.email === c.email)).slice(0, 8).map((c: any) => (
                          <button key={c.id || c.email} type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }} disabled={busy} onClick={() => setAddEmail(c.email)}>
                            {c.name || c.email}
                          </button>
                        ))}
                      </div>
                    )}
                  </form>
                )}
                {!isAdmin && (
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.75rem' }}>{t('team.only_a_team_admin_can')}</p>
                )}
              </div>

              {/* Shared settings */}
              <div className="glass-panel" style={{ padding: '1.25rem' }}>
                <h4 style={{ fontSize: '0.95rem', marginBottom: '0.75rem' }}>{t('team.shared_settings')}</h4>
                {settings ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxWidth: '560px' }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.85rem', fontWeight: 600 }}>
                      {t('team.who_can_start_meetings_in')}
                      <select
                        className="premium-input"
                        value={settings.who_can_start}
                        disabled={!isAdmin || busy}
                        onChange={(e) => void handleSaveSettings({ who_can_start: e.target.value as 'any_member' | 'admin_only' })}
                        style={{ height: '44px' }}
                      >
                        <option value="any_member">{t('team.any_member')}</option>
                        <option value="admin_only">{t('team.admins_only')}</option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.85rem', fontWeight: 600, cursor: isAdmin ? 'pointer' : 'default' }}>
                      <input
                        type="checkbox"
                        checked={settings.default_require_waiting_room}
                        disabled={!isAdmin || busy}
                        onChange={(e) => void handleSaveSettings({ default_require_waiting_room: e.target.checked })}
                      />
                      {t('team.new_team_meetings_use_a')}
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.85rem', fontWeight: 600 }}>
                      {t('team.default_meeting_duration')}
                      <select
                        className="premium-input"
                        value={clampDurationToTier(settings.default_duration, planTier)}
                        disabled={!isAdmin || busy}
                        onChange={(e) => void handleSaveSettings({ default_duration: e.target.value })}
                        style={{ height: '44px' }}
                      >
                        {durationOptions.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </label>
                    {!isAdmin && <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('team.only_a_team_admin_can_2')}</p>}
                  </div>
                ) : (
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('team.settings_could_not_be_loaded')}</p>
                )}
                {/* Phase D (44): team branding, admin only. */}
                {isAdmin && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxWidth: '560px', marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border-color)' }}>
                    <h4 style={{ fontSize: '0.95rem', margin: 0 }}>{t('team.team_branding')}</h4>
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
                      {t('team.the_teams_logo_and_colour')}
                    </p>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.85rem', fontWeight: 600 }}>
                      {t('team.logo_url')}
                      <input
                        className="premium-input"
                        type="url"
                        value={brandLogoUrl}
                        onChange={(e) => setBrandLogoUrl(e.target.value)}
                        disabled={busy}
                        placeholder="https://.../team-logo.png"
                        style={{ height: '44px' }}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.85rem', fontWeight: 600 }}>
                      {t('team.accent_colour')}
                      <input
                        type="color"
                        value={/^#[0-9a-fA-F]{6}$/.test(brandAccent) ? brandAccent : '#3B82F6'}
                        onChange={(e) => setBrandAccent(e.target.value)}
                        disabled={busy}
                        style={{ width: '56px', height: '36px', padding: 0, border: '1px solid var(--border-color)', borderRadius: '6px', background: 'none', cursor: 'pointer' }}
                      />
                    </label>
                    <div>
                      <button type="button" className="premium-btn premium-btn-primary" disabled={busy} onClick={() => void saveTeamBrand()} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                        {t('team.save_team_brand')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Schedule a team meeting */}
              <div className="glass-panel" style={{ padding: '1.25rem' }}>
                <h4 style={{ fontSize: '0.95rem', marginBottom: '0.75rem' }}>{t('team.schedule_a_team_meeting')}</h4>
                {!canSchedule ? (
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    {t('team.this_team_only_lets_admins')}
                  </p>
                ) : (
                  <form onSubmit={handleScheduleTeamMeeting} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxWidth: '560px' }}>
                    <input
                      className="premium-input"
                      placeholder={t('team.meeting_title')}
                      value={schedTitle}
                      onChange={(e) => setSchedTitle(e.target.value)}
                      disabled={busy}
                      style={{ height: '44px' }}
                    />
                    <input
                      className="premium-input"
                      type="datetime-local"
                      value={schedTime}
                      onChange={(e) => setSchedTime(e.target.value)}
                      disabled={busy}
                      style={{ height: '44px' }}
                    />
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={schedPasscodeEnabled}
                        onChange={(e) => {
                          setSchedPasscodeEnabled(e.target.checked);
                          if (e.target.checked && !schedPasscode) setSchedPasscode(generateMeetingPasscode());
                        }}
                      />
                      {t('team.protect_with_a_passcode')}
                    </label>
                    {schedPasscodeEnabled && (
                      <input
                        className="premium-input"
                        value={schedPasscode}
                        onChange={(e) => setSchedPasscode(e.target.value.toUpperCase())}
                        disabled={busy}
                        placeholder={t('team.passcode')}
                        style={{ height: '44px' }}
                      />
                    )}
                    <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Uses the team's defaults, waiting room {settings?.default_require_waiting_room ? 'on' : 'off'}, duration {settings?.default_duration || '40m limit'}. Every member sees it on their dashboard.
                    </p>
                    <div>
                      <button type="submit" className="premium-btn premium-btn-primary" disabled={busy || !schedTitle.trim() || !schedTime} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <Calendar size={16} /> Schedule in “{selectedTeam.name}”
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Team meetings: upcoming and live first, then the
                  per-team history of past meetings (Phase D, 44). */}
              <div className="glass-panel" style={{ padding: '1.25rem' }}>
                <h4 style={{ fontSize: '0.95rem', marginBottom: '0.75rem' }}>Team meetings ({teamMeetings.length})</h4>
                {teamMeetings.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('team.no_meetings_in_this_team')}</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    {(() => {
                      const past = teamMeetings.filter((m: any) => m.status === 'Completed');
                      const upcoming = teamMeetings.filter((m: any) => m.status !== 'Completed');
                      const row = (m: any) => (
                        <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--bg-card)' }}>
                          <div style={{ width: '36px', height: '36px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: m.status === 'In Progress' ? 'rgba(16, 185, 129, 0.15)' : m.status === 'Scheduled' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(100, 116, 139, 0.1)' }}>
                            {m.status === 'Completed' ? <CheckCircle2 size={18} color="#64748B" /> : m.status === 'In Progress' ? <Play size={16} style={{ color: '#10B981' }} /> : <Clock size={18} color="#3B82F6" />}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '0.9rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.title}</div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              {(() => { try { return new Date(m.time).toLocaleString(); } catch (e) { return m.time; } })()} &bull; {m.duration} &bull; Host: {m.host || '-'}
                            </div>
                          </div>
                          <span className={`badge ${m.status === 'Completed' ? 'badge-success' : m.status === 'In Progress' ? 'badge-premium' : 'badge-info'}`}>{m.status}</span>
                          {m.status !== 'Completed' && (
                            <button
                              type="button"
                              className="premium-btn premium-btn-accent"
                              style={{ padding: '0.4rem 1rem', fontSize: '0.8rem', borderRadius: '4px' }}
                              onClick={() => onStartMeeting(m.title, undefined, true, m.id)}
                            >
                              {m.status === 'In Progress' ? 'Join Now' : 'Join'}
                            </button>
                          )}
                        </div>
                      );
                      return (<>
                        {upcoming.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Upcoming and live ({upcoming.length})</span>
                            {upcoming.map(row)}
                          </div>
                        )}
                        {past.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Meeting history ({past.length})</span>
                            {past.map(row)}
                          </div>
                        )}
                      </>);
                    })()}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
