import React, { useState, useEffect, useRef } from 'react';
import { safeUuid } from '../utils/safeUuid';
import { ShieldAlert, ArrowLeft, Loader2, Sparkles, UserPlus, CheckCircle } from 'lucide-react';
import { giinApi, supabase, isMeetingHostForUser } from '../supabaseClient';
import { t } from '../i18n';
import { formatMoney, PAYMENT_METHODS } from '../utils/payments';
import { useTapProps } from '../hooks/useTapProps';

interface WaitroomProps {
  meetingId: string;
  initialPasscode?: string;
  // Display name already collected on the pre-join check screen. This is
  // the single source: the check screen writes it, the Waitroom uses it ,
  // no second name store, no re-typing for guests who already gave it.
  initialDisplayName?: string;
  user: { id: string; name: string; email: string } | null;
  onAdmitted: (meetingTitle: string, participantId: string, displayName: string, passcode?: string) => void;
  onDeclined: () => void;
  onBack: () => void;
  // Phase 3 (Feature 4), shared workspace brand, passed from App.
  brandName?: string;
  logoUrl?: string;
  // Live Interview Mode: a verified interview token is the credential,
  // so the passcode gate is skipped. The token was verified server-side
  // before this screen mounted, and the participant row it created is
  // already in localStorage.
  bypassPasscode?: boolean;
}

export const Waitroom: React.FC<WaitroomProps> = ({
  meetingId,
  initialPasscode = '',
  initialDisplayName = '',
  user,
  onAdmitted,
  onDeclined,
  onBack,
  brandName = 'GiinMeet',
  logoUrl = '/logo.png',
  bypassPasscode = false
}) => {
  const tapProps = useTapProps();
  const [meetingDetails, setMeetingDetails] = useState<{ title: string; passcode: string; require_waiting_room?: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  
  // Passcode entry states
  const [passcode, setPasscode] = useState(initialPasscode);
  const [passcodeValidated, setPasscodeValidated] = useState(false);
  const [passcodeError, setPasscodeError] = useState('');

  // Profile entry states, the name comes from the pre-join check screen
  // (initialDisplayName) or the signed-in account; guests who skipped the
  // check still get the form below.
  const [displayName, setDisplayName] = useState(initialDisplayName || user?.name || '');
  // Phase C2b (11), organisation badge text (optional, guests).
  const [organisation, setOrganisation] = useState('');
  const [participantId, setParticipantId] = useState<string>('');
  // Phase 1 (item 4): one join tap is one admit request. The join
  // form submit and the auto-join effect can both fire
  // joinWaitingRoom, and a double tap fires it twice, and each call
  // inserts a fresh Waiting row (the rejoin route only dedupes when
  // this browser already holds a participant row id). This ref
  // collapses every repeat call into the first in-flight request, so
  // one guest is never two waiting rows and the host is never asked
  // twice. It is cleared only when the join fails, so a failed join
  // can still be retried from the error screen.
  const joinRequestRef = useRef(false);
  // Refresh race guard: the admitted-flag bypass and the auto-join
  // effect can both fire on refresh. Admit into the room once only.
  const admittedOnceRef = useRef(false);
  const admitOnce = (title: string, key: string, name: string, code?: string) => {
    if (admittedOnceRef.current) return;
    admittedOnceRef.current = true;
    onAdmitted(title, key, name, code);
  };


  const [waitingStatus, setWaitingStatus] = useState<'Waiting' | 'Admitted' | 'Declined' | 'None'>('None');
  const [guestKey] = useState(() => user?.id || safeUuid());

  // Round 9 (9A/9B/9C): a hard stop shown instead of the join form ,
  // removed by the host, link expired, or meeting ended.
  const [blocked, setBlocked] = useState<null | 'removed' | 'expired' | 'ended'>(null);

  // Phase D (38): branded waiting room, agenda preview and countdown,
  // knock, and messages from the host while waiting.
  const [preview, setPreview] = useState<{
    title: string; time: string | null; status: string | null;
    agenda: { id: string; text: string; startTime?: string; endTime?: string; durationMinutes?: number }[];
    welcomeMessage?: string | null;
    e2eeEnabled: boolean; requireWaitingRoom: boolean;
    brand: { name: string; logoUrl: string | null; accent: string | null; slogan: string | null } | null;
    greenRoom?: { enabled: boolean; live: boolean; configured: boolean };
  } | null>(null);
  // Phase 7 (E9), webinar registration. Optional, never a gate:
  // the guest registers here, then joins exactly as before. A
  // webinar the guest already registered for (same email, same
  // browser) shows the thanks note instead of the form again.
  const [webinarStatus, setWebinarStatus] = useState<'unknown' | 'webinar' | 'normal' | 'unavailable'>('unknown');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [regDone, setRegDone] = useState(false);
  const [regError, setRegError] = useState('');

  const [knockMessage, setKnockMessage] = useState('');
  const [knockSent, setKnockSent] = useState(false);
  const [knockError, setKnockError] = useState('');
  const [lobbyMessage, setLobbyMessage] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [regularChecked, setRegularChecked] = useState(false);

  // Phase 7 (E5), paid meeting gate. The price is read once on entry:
  // a paid meeting shows its price here before any join is attempted,
  // and a guest who has not paid (or been granted access by the host)
  // cannot join. The host always passes, and the LiveKit token route
  // is the final gate either way, so a stale screen cannot slip in.
  // Until a payment provider is connected, nobody can pay: a guest
  // can only reserve a place, and the host grants access by hand.
  const [paidGate, setPaidGate] = useState<any | null>(null);
  const [paidEmail, setPaidEmail] = useState('');
  const [paidVerified, setPaidVerified] = useState(false);
  const [checkEmail, setCheckEmail] = useState('');
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [reserveName, setReserveName] = useState('');
  const [reserveEmail, setReserveEmail] = useState('');
  const [reserveMethod, setReserveMethod] = useState('mobile_money');
  const [reserving, setReserving] = useState(false);
  const [reserveNote, setReserveNote] = useState<string | null>(null);
  const paidLinkRef = useRef(false);
  const paidBlocked = !!paidGate && !!paidGate.isPaid && !paidGate.isHost && paidGate.ownStatus !== 'paid' && !paidVerified;

  // Countdown clock: re-renders once a minute while waiting.
  useEffect(() => {
    if (waitingStatus !== 'Waiting') return;
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, [waitingStatus]);

  // Phase D (38): load the waiting-room preview (brand, agenda, start
  // time). Best-effort: a missing Phase D setup leaves the plain
  // waiting room, never a failure.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const p = await giinApi.getWaitingRoomPreview(meetingId);
        if (active) setPreview(p);
      } catch (e) { /* plain waiting room stands */ }
    })();
    return () => { active = false; };
  }, [meetingId]);

  // Phase 7 (E5): load the paid status for this meeting. A missing
  // Phase 7 setup answers NOT_CONFIGURED and the meeting is treated
  // as free; a failed read leaves the gate unknown and the join
  // proceeds, the token route decides.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const result: any = await giinApi.getPaidMeeting(meetingId, user?.email || undefined);
        if (active && result?.ok && result.paid) setPaidGate(result.paid);
        else if (active) setPaidGate({ isPaid: false, isHost: false, ownStatus: 'none' });
      } catch (e) {
        if (active) setPaidGate({ isPaid: false, isHost: false, ownStatus: 'none' });
      }
    })();
    return () => { active = false; };
  }, [meetingId]);

  // Phase 7 (E5): once this browser holds a participant row and the
  // guest proved a paid email, link the payment to the row, so the
  // token route can match it. Fire-and-forget, once.
  useEffect(() => {
    if (!participantId || !paidEmail || paidLinkRef.current) return;
    paidLinkRef.current = true;
    void giinApi.linkPaidParticipant(meetingId, participantId, paidEmail);
  }, [participantId, paidEmail, meetingId]);

  // Phase 7 (E9): is this meeting a webinar? Best-effort: a missing
  // Phase 7 setup leaves the plain waiting room, never a failure.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data: any = await giinApi.getWebinarStatus(meetingId);
        if (!active) return;
        if (!data || data.ok === false) { setWebinarStatus('unavailable'); return; }
        setWebinarStatus(data.isWebinar ? 'webinar' : 'normal');
        try {
          if (data.isWebinar && localStorage.getItem(`giin_webinar_registered_${meetingId}`)) setRegDone(true);
        } catch (e) { /* the form still works without the flag */ }
      } catch (e) {
        if (active) setWebinarStatus('unavailable');
      }
    })();
    return () => { active = false; };
  }, [meetingId]);

  // Phase 7 (E9): register this guest for the webinar. The server
  // validates name and email; a failure is shown, never swallowed.
  const handleWebinarRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regBusy) return;
    setRegBusy(true);
    setRegError('');
    try {
      const name = (regName || displayName || user?.name || '').trim();
      const email = (regEmail || user?.email || '').trim();
      await giinApi.registerForWebinar(meetingId, name, email);
      setRegDone(true);
      try { localStorage.setItem(`giin_webinar_registered_${meetingId}`, '1'); } catch (err) { /* thanks note only */ }
    } catch (err: any) {
      setRegError(err?.message || t('web.registration_failed'));
    } finally {
      setRegBusy(false);
    }
  };

  // Round 9 (9B/9C): an ended meeting or an expired link stops here,
  // with a plain message, before any join is attempted. Both reads
  // are best-effort; the token route is the final gate either way.
  useEffect(() => {
    (async () => {
      try {
        const { data } = await giinApi.getMeetingDetails(meetingId);
        if (data && (data as any).status === 'Completed') { setBlocked('ended'); setLoading(false); return; }
      } catch (e) { /* fail closed below: the join still goes through the token route */ }
      try {
        const exp = await giinApi.getMeetingLinkExpiry(meetingId);
        if (exp && exp.expiresAt && exp.mode !== 'on-end' && new Date(exp.expiresAt).getTime() < Date.now()) {
          setBlocked('expired'); setLoading(false); return;
        }
      } catch (e) { /* no expiry on file: the link is live */ }
    })();
  }, [meetingId]);

  // If already admitted once, bypass waitroom completely, unless the
  // meeting has since ENDED, in which case the old link must not
  // re-enter (the flag is per-browser and was never cleared on the
  // guest's side). Check the meeting status first.
  useEffect(() => {
    if (localStorage.getItem(`admitted_meeting_${meetingId}`) !== 'true') return;
    (async () => {
      try {
        const { data } = await giinApi.getMeetingDetails(meetingId);
        if (data && (data as any).status === 'Completed') {
          setBlocked('ended');
          setLoading(false);
          return;
        }
        // Round 9 (9A): a removed guest must never slip through the
        // admitted-flag bypass, their row is 'Removed', not 'Admitted'.
        // A guest who left and came back gets the same row reactivated;
        // a Waiting/Declined row falls back to the normal form (the
        // token route refuses anyone who is not Admitted anyway).
        const rowId = localStorage.getItem(`giin_participant_row_${meetingId}`);
        // The local flag alone never admits anyone (Suku, 2026-12-11):
        // only a server row that is Admitted right now, or a rejoin the
        // server grants as Admitted, skips the waiting room. A new
        // waiting join stays on the waiting screen until the host admits.
        if (!rowId) {
          try { localStorage.removeItem(`admitted_meeting_${meetingId}`); } catch (e) {}
          return;
        }
        const rowStatus = await giinApi.checkParticipantStatus(rowId, meetingId);
        if (rowStatus === 'Removed') { setBlocked('removed'); setLoading(false); return; }
        if (rowStatus === 'Left') {
          try {
            const rejoined: any = await giinApi.joinMeetingRoom(meetingId, user?.name || displayName || 'Guest', user?.id, 'Participant', 'Admitted');
            if (rejoined?.id) { try { localStorage.setItem(`giin_participant_row_${meetingId}`, rejoined.id); } catch (e) {} }
            if (rejoined?.status !== 'Admitted') {
              // Back after the 3 minute grace: waiting screen, host
              // sees the request and admits again.
              try { localStorage.removeItem(`admitted_meeting_${meetingId}`); } catch (e) {}
              if (rejoined?.id && rejoined?.status === 'Waiting') {
                setParticipantId(rejoined.id);
                setWaitingStatus('Waiting');
              }
              return;
            }
          } catch (e: any) {
            if (String(e?.message || '').startsWith('REMOVED')) { setBlocked('removed'); setLoading(false); return; }
            return;
          }
        } else if (rowStatus !== 'Admitted') {
          try { localStorage.removeItem(`admitted_meeting_${meetingId}`); } catch (e) {}
          return;
        }
      } catch (e) {
        // Fix Round 7 (#13): a failed status check must NOT admit
        // anyone - fail CLOSED. The guest falls back to the normal
        // waiting-room flow (the details effect below shows the form);
        // if the host admits them there, they join as usual.
        return;
      }
      const savedTitle = localStorage.getItem(`admitted_meeting_title_${meetingId}`) || 'GIIN MEET Call';
      const savedName = localStorage.getItem(`admitted_meeting_name_${meetingId}`) || displayName || user?.name || 'Guest';
      admitOnce(savedTitle, user?.id || guestKey, savedName);
    })();
  }, [meetingId, onAdmitted, user]);

  // Removed screen: host re-invite flips our row to Admitted.
  // Poll and enter automatically, no refresh, no second join.
  useEffect(() => {
    if (blocked !== 'removed') return;
    const rowId = (() => { try { return localStorage.getItem(`giin_participant_row_${meetingId}`); } catch (e) { return null; } })();
    if (!rowId) return;
    let alive = true;
    const check = async () => {
      try {
        const status = await giinApi.checkParticipantStatus(rowId, meetingId);
        if (!alive || status !== 'Admitted') return;
        const title = localStorage.getItem(`admitted_meeting_title_${meetingId}`) || meetingDetails?.title || 'GIIN MEET Call';
        const name = localStorage.getItem(`admitted_meeting_name_${meetingId}`) || displayName || user?.name || 'Guest';
        try {
          localStorage.setItem(`admitted_meeting_${meetingId}`, 'true');
          localStorage.setItem(`admitted_meeting_title_${meetingId}`, title);
          localStorage.setItem(`admitted_meeting_name_${meetingId}`, name);
        } catch (e) {}
        setBlocked(null);
        setWaitingStatus('Admitted');
        admitOnce(title, user?.id || rowId, name);
      } catch (e) { /* keep waiting for re-invite */ }
    };
    check();
    const id = setInterval(check, 3000);
    return () => { alive = false; clearInterval(id); };
  }, [blocked, meetingId]);

  // Load meeting details on mount
  useEffect(() => {
    const fetchDetails = async () => {
      try {
        const { data, error } = await giinApi.getMeetingDetails(meetingId);
        if (error || !data) {
          setErrorMsg('Meeting does not exist or has been deleted.');
        } else {
          setMeetingDetails({ ...(data as any), passcode: (data as any).passcode || '' });
          // An ended meeting stays ended: stop here with a plain message
          // instead of letting the guest wait forever for a host who
          // will never admit them (the token route rejects ended
          // meetings too, as a second line of defence).
          if ((data as any).status === 'Completed') {
            setBlocked('ended');
            setLoading(false);
            return;
          }
          // Host bypass (server truth): the meeting's creator never verifies
          // a passcode and never waits. Admit them straight into the room.
          if (user?.id && (await isMeetingHostForUser(data, user))) {
            try {
              const hostRow: any = await giinApi.joinMeetingRoom(meetingId, user.name || 'You', user.id, 'Admin', 'Admitted');
              if (hostRow?.id) {
                try { localStorage.setItem(`giin_participant_row_${meetingId}`, hostRow.id); } catch (e) {}
              }
            } catch (e) { /* host entry does not depend on the row write */ }
            try {
              localStorage.setItem(`admitted_meeting_${meetingId}`, 'true');
              localStorage.setItem(`admitted_meeting_title_${meetingId}`, data.title || 'GIIN MEET Call');
              localStorage.setItem(`admitted_meeting_name_${meetingId}`, user.name || 'You');
            } catch (e) {}
            admitOnce(data.title || 'GIIN MEET Call', user.id, user.name || 'You');
            return;
          }
          // Passcode: verified SERVER-side (see giinApi.verifyPasscode).
          // The passcode is never compared in this component, the
          // meetings table is publicly readable, so a client-side
          // comparison was only ever a UI gate, not a secret. A code that
          // arrived in the invite link is verified the same way; a meeting
          // with no passcode at all skips the form.
          // Live Interview Mode: a verified interview token is the
          // credential, so the passcode gate is skipped entirely.
          if (bypassPasscode) {
            setPasscodeValidated(true);
          } else {
            try {
              const verdict = await giinApi.verifyPasscode(meetingId, initialPasscode);
              if (verdict.valid) {
                setPasscodeValidated(true);
              } else if (!verdict.hasPasscode) {
                setPasscodeValidated(true);
              }
              // Otherwise the form stays up with the link's code prefilled
              // so the user can correct it.
            } catch (e: any) {
              setPasscodeError(e?.message || 'Could not verify the passcode. Please check your connection and try again.');
            }
          }
        }
      } catch (err) {
        console.error('Failed to load meeting details:', err);
        setErrorMsg('Unable to reach authentication servers.');
      } finally {
        setLoading(false);
      }
    };
    fetchDetails();
  }, [meetingId, initialPasscode, user]);

  // Fix Round 6 (Phase 6), the host may end the meeting while someone
  // is still here (passcode screen or waiting room, before any
  // participant row exists). Poll the meeting itself, not just the
  // participant row: an ended meeting shows the ended message instead
  // of a wait that never ends.
  useEffect(() => {
    if (waitingStatus === 'Admitted') return;
    let active = true;
    const checkEnded = async () => {
      try {
        const { data } = await giinApi.getMeetingDetails(meetingId);
        if (active && data && (data as any).status === 'Completed') {
          setErrorMsg('This meeting has ended. The invite link no longer works.');
          setWaitingStatus('None');
          setLoading(false);
        }
      } catch (e) { /* transient: keep waiting */ }
    };
    const id = setInterval(checkEnded, 5000);
    return () => { active = false; clearInterval(id); };
  }, [meetingId, waitingStatus]);

  // Real-time waiting room status checking with fallback polling and instant broadcast channel
  useEffect(() => {
    if (waitingStatus !== 'Waiting') return;

    let active = true;

    // 1. Database fallback checking (if participantId is available)
    let checking = false;
    const checkStatus = async () => {
      if (!active || checking) return;
      checking = true;
      try {
        const status = await giinApi.checkParticipantStatus(participantId, meetingId, displayName);
        if (status === 'Admitted' && active) {
          setWaitingStatus('Admitted');
          localStorage.setItem(`admitted_meeting_${meetingId}`, 'true');
          localStorage.setItem(`admitted_meeting_title_${meetingId}`, meetingDetails?.title || 'GIIN MEET Call');
          localStorage.setItem(`admitted_meeting_name_${meetingId}`, displayName);
          admitOnce(meetingDetails?.title || 'GIIN MEET Call', participantId, displayName);
        } else if (status === 'Declined' && active) {
          setWaitingStatus('Declined');
          onDeclined();
        }
      } catch (err) {
        console.error('Waiting status check failure:', err);
      } finally {
        checking = false;
      }
    };

    checkStatus();

    // 2. Instant Broadcast Channel subscription
    const waitChannel = supabase.channel(`sig-webrtc-${meetingId}`, {
      config: {
        broadcast: { self: false }
      }
    });
    
    waitChannel
      .on('broadcast', { event: 'waitroom-message' }, (payload: any) => {
        const data = payload.payload;
        if (data && data.server && (data.targetKey === guestKey || (participantId && data.targetKey === participantId)) && typeof data.message === 'string') {
          setLobbyMessage(data.message);
        }
      })
      .on('broadcast', { event: 'waitroom-response' }, (payload: any) => {
        const data = payload.payload;
        if (data.targetKey === guestKey || (participantId && data.targetKey === participantId) || (data.targetName && displayName && String(data.targetName).trim().toLowerCase() === displayName.trim().toLowerCase())) {
          if (data.status === 'Admitted' && active) {
            setWaitingStatus('Admitted');
            localStorage.setItem(`admitted_meeting_${meetingId}`, 'true');
            localStorage.setItem(`admitted_meeting_title_${meetingId}`, meetingDetails?.title || 'GIIN MEET Call');
            localStorage.setItem(`admitted_meeting_name_${meetingId}`, displayName);
            admitOnce(meetingDetails?.title || 'GIIN MEET Call', data.targetKey, displayName);
          } else if (data.status === 'Declined' && active) {
            setWaitingStatus('Declined');
            onDeclined();
          }
        }
      })
      .subscribe();

    // 3. Broadcast presence request to host every 2 seconds
    const broadcastInterval = setInterval(() => {
      waitChannel.send({
        type: 'broadcast',
        event: 'waitroom-request',
        payload: {
          senderKey: guestKey,
          name: displayName,
          // The database participant row id, once we have it. The host
          // admits by this id, the signalling key alone matches no
          // database row, so the host's admit used to leave the guest
          // stuck on 'Waiting' in the database forever.
          participantRowId: participantId || undefined
        }
      });
    }, 2000);

    // Standby database polling fallback every 2 seconds. iPhone
    // Safari suspends timers when the tab sleeps, so waking the
    // phone, returning to the tab, or coming back online checks
    // admission at once instead of waiting for a throttled timer.
    const pollInterval = setInterval(checkStatus, 2000);
    const wakeCheck = () => { if (document.visibilityState === 'visible') checkStatus(); };
    document.addEventListener('visibilitychange', wakeCheck);
    window.addEventListener('focus', wakeCheck);
    window.addEventListener('pageshow', wakeCheck);
    window.addEventListener('online', wakeCheck);

    return () => {
      active = false;
      supabase.removeChannel(waitChannel);
      clearInterval(broadcastInterval);
      clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', wakeCheck);
      window.removeEventListener('focus', wakeCheck);
      window.removeEventListener('pageshow', wakeCheck);
      window.removeEventListener('online', wakeCheck);
    };
  }, [participantId, waitingStatus, meetingDetails, displayName, onAdmitted, onDeclined, guestKey, meetingId]);

  // Handle Passcode Validation, server-side only. The typed code is sent
  // to /api/meetings/verify-passcode and only a true/false comes back;
  // the real passcode never reaches this component.
  const handleVerifyPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingDetails) return;
    setPasscodeError('');
    setLoading(true);
    try {
      const verdict = await giinApi.verifyPasscode(meetingId, passcode);
      if (verdict.valid) {
        // Joining itself happens in the auto-join effect below, which
        // uses the account name or the name from the pre-join check.
        setPasscodeValidated(true);
      } else {
        setPasscodeError('Invalid passcode. Please check and try again.');
      }
    } catch (err: any) {
      setPasscodeError(err?.message || 'Could not verify the passcode. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  // Join wait list in database
  const joinWaitingRoom = async (name: string, _pcode?: string, org?: string) => {
    if (!name.trim()) return;
    // Phase 1 (item 4): a repeat tap while a join request is pending
    // creates no second request. See joinRequestRef above.
    if (joinRequestRef.current) return;
    joinRequestRef.current = true;
    setLoading(true);
    // Phase D (38): regulars bypass the lobby. The check is
    // server-side (the host's list); the token route is the final
    // gate, so a bypass here never admits someone the server refuses.
    if (user?.id && !regularChecked) {
      setRegularChecked(true);
      try {
        if (await giinApi.checkRegularBypass(meetingId)) {
          const data = await giinApi.joinMeetingRoom(meetingId, name, user.id, 'Participant', 'Admitted', org || organisation || undefined);
          if (data) {
            setParticipantId(data.id);
            try { localStorage.setItem(`giin_participant_row_${meetingId}`, data.id); } catch (e) {}
          }
          setWaitingStatus('Admitted');
          localStorage.setItem(`admitted_meeting_${meetingId}`, 'true');
          localStorage.setItem(`admitted_meeting_title_${meetingId}`, meetingDetails?.title || 'GIIN MEET Call');
          localStorage.setItem(`admitted_meeting_name_${meetingId}`, name);
          admitOnce(meetingDetails?.title || 'GIIN MEET Call', user.id, name, passcode || initialPasscode || undefined);
          return;
        }
      } catch (e: any) {
        if (String(e?.message || '').startsWith('REMOVED')) { setBlocked('removed'); setLoading(false); return; }
        /* not a regular: fall through to the lobby */
      }
    }
    try {
      // Fix Round 7 (#6): a locked meeting does NOT auto-admit.
      const isLockedForJoin = meetingDetails?.require_waiting_room === false ? await giinApi.getMeetingLock(meetingId) : false;
      if (meetingDetails?.require_waiting_room === false && !isLockedForJoin) {
        // Immediately admit, but still write the participant row, so the
        // host sees this guest in the room and host controls (kick) work.
        // The old code returned without a row, leaving the guest invisible
        // to the host's participant list. Best-effort: admission itself
        // does not depend on the write.
        try {
          const data = await giinApi.joinMeetingRoom(meetingId, name, user?.id, 'Participant', 'Admitted', org || organisation || undefined);
          if (data && data.status !== 'Admitted') {
            // Server said waiting, not admitted. Follow the server.
            setParticipantId(data.id);
            try { localStorage.setItem(`giin_participant_row_${meetingId}`, data.id); } catch (e) {}
            setWaitingStatus('Waiting');
            setLoading(false);
            return;
          }
          if (data) {
            setParticipantId(data.id);
            try { localStorage.setItem(`giin_participant_row_${meetingId}`, data.id); } catch (e) {}
          }
        } catch (e: any) {
          // Removed rule: open meeting does not override removal.
          if (String(e?.message || '').startsWith('REMOVED')) { setBlocked('removed'); setLoading(false); return; }
          console.warn('[Waitroom] Could not write participant row for immediate admit:', e?.message);
        }
        // Immediately admit!
        setWaitingStatus('Admitted');
        localStorage.setItem(`admitted_meeting_${meetingId}`, 'true');
        localStorage.setItem(`admitted_meeting_title_${meetingId}`, meetingDetails.title || 'GIIN MEET Call');
        localStorage.setItem(`admitted_meeting_name_${meetingId}`, name);
        admitOnce(meetingDetails.title || 'GIIN MEET Call', user?.id || guestKey, name, passcode || initialPasscode || undefined);
        return;
      }

      const data = await giinApi.joinMeetingRoom(meetingId, name, user?.id, 'Participant', undefined, org || organisation || undefined);
      // Already admitted in this meeting (refresh or rejoin): go
      // straight in, never announce a second waiting-room request.
      if (data && data.status === 'Admitted') {
        setParticipantId(data.id);
        try { localStorage.setItem(`giin_participant_row_${meetingId}`, data.id); } catch (e) {}
        setWaitingStatus('Admitted');
        localStorage.setItem(`admitted_meeting_${meetingId}`, 'true');
        localStorage.setItem(`admitted_meeting_title_${meetingId}`, meetingDetails?.title || 'GIIN MEET Call');
        localStorage.setItem(`admitted_meeting_name_${meetingId}`, name);
        admitOnce(meetingDetails?.title || 'GIIN MEET Call', user?.id || data.id, name, passcode || initialPasscode || undefined);
        return;
      }
      setWaitingStatus('Waiting');
      if (data) {
        setParticipantId(data.id);
        // Remember our own participant row id. Guests have user_id NULL in
        // the database, so this row id is the only reliable way to identify
        // our own row later (e.g. when the host kicks us).
        try { localStorage.setItem(`giin_participant_row_${meetingId}`, data.id); } catch (e) {}
      }
    } catch (err: any) {
      // Phase 1 (item 4): the join failed, so a retry is allowed.
      joinRequestRef.current = false;
      console.error('Could not join the waiting room:', err);
      // Round 9 (9A): the rejoin route refused a removed participant.
      if (String(err?.message || '').startsWith('REMOVED')) { setBlocked('removed'); return; }
      setErrorMsg(t('wait.could_not_join_the_waiting', { v1: err?.message || 'please check your connection and try again.' }));
    } finally {
      setLoading(false);
    }
  };

  // Anyone who already has a display name, signed-in account name, or
  // the name collected on the pre-join check screen, joins straight away
  // once the passcode step is done (or there is none). Guests without a
  // name yet still get the name form below.
  useEffect(() => {
    if (!passcodeValidated || waitingStatus !== 'None' || !meetingDetails) return;
    // Phase 7 (E5): wait for the paid gate, and never auto-join a
    // paid meeting without payment or a host grant.
    if (!paidGate || paidBlocked) return;
    const effectiveName = user?.name || displayName.trim();
    if (effectiveName) {
      joinWaitingRoom(effectiveName, undefined);
    }
  }, [passcodeValidated, waitingStatus, meetingDetails, user, displayName, paidGate, paidBlocked]);

  // Phase D (38c): knock, one line to the host, while waiting.
  const sendKnock = async () => {
    if (!knockMessage.trim() || !participantId) return;
    setKnockError('');
    try {
      await giinApi.knockWaitingRoom(meetingId, participantId, knockMessage.trim());
      setKnockSent(true);
    } catch (e: any) {
      setKnockError(e?.message || 'Could not send your knock. Try again.');
    }
  };

  const handleNameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !meetingDetails) return;
    joinWaitingRoom(displayName, meetingDetails.passcode, organisation);
  };

  if (loading) {
    const loadingMessage = waitingStatus === 'Waiting' 
      ? 'Wait for Host to admit you...' 
      : 'Configuring secure tunnel...';
    return (
      <div className="flex-center" style={{ minHeight: '80vh', flexDirection: 'column', gap: '1rem' }}>
        <Loader2 size={40} className="mic-indicator" color="var(--color-primary)" style={{ animation: 'spin 1.5s linear infinite' }} />
        <span style={{ fontSize: '1rem', color: 'var(--text-muted)', fontFamily: 'var(--font-sans)', fontWeight: 500 }}>{loadingMessage}</span>
      </div>
    );
  }

  if (blocked) {
    const copy = blocked === 'removed'
      ? { title: t('wait.you_were_removed_from_this'), text: t('wait.the_host_removed_you_you') }
      : blocked === 'expired'
      ? { title: t('wait.this_meeting_link_has_expired'), text: t('wait.this_link_is_no_longer') }
      : { title: t('wait.this_meeting_has_ended'), text: t('wait.the_meeting_has_ended_the') };
    return (
      <div className="flex-center" style={{ minHeight: '80vh', padding: '2rem' }}>
        <div className="glass-panel" style={{ maxWidth: '400px', width: '100%', padding: '2.5rem', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ alignSelf: 'center', width: '56px', height: '56px', borderRadius: '50%', backgroundColor: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifySelf: 'center', justifyContent: 'center', color: '#EF4444' }}>
            <ShieldAlert size={28} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', marginBottom: '0.5rem' }}>{copy.title}</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{copy.text}</p>
          </div>
          <button type="button" {...tapProps('back', onBack)} className="premium-btn premium-btn-secondary" style={{ width: '100%', justifyContent: 'center' }}>
            <ArrowLeft size={16} />
            <span>{t('wait.go_back')}</span>
          </button>
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="flex-center" style={{ minHeight: '80vh', padding: '2rem' }}>
        <div className="glass-panel" style={{ maxWidth: '400px', width: '100%', padding: '2.5rem', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div style={{ alignSelf: 'center', width: '56px', height: '56px', borderRadius: '50%', backgroundColor: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifySelf: 'center', justifyContent: 'center', color: '#EF4444' }}>
            <ShieldAlert size={28} />
          </div>
          <div>
            <h3 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', marginBottom: '0.5rem' }}>{t('wait.connection_denied')}</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{errorMsg}</p>
          </div>
          <button type="button" {...tapProps('back', onBack)} className="premium-btn premium-btn-secondary" style={{ width: '100%', justifyContent: 'center' }}>
            <ArrowLeft size={16} />
            <span>{t('wait.go_back')}</span>
          </button>
          <button
            type="button"
            {...tapProps('try-again', () => {
              setErrorMsg('');
              joinWaitingRoom(displayName || user?.name || 'Guest', meetingDetails?.passcode);
            })}
            className="premium-btn premium-btn-primary"
            style={{ width: '100%', justifyContent: 'center' }}
          >
            <span>{t('wait.try_again')}</span>
          </button>
        </div>
      </div>
    );
  }

  // Phase 7 (E5): a paid meeting stops here for anyone who has not
  // paid and has not been granted access. The guest sees the price,
  // checks an email the host already granted, or reserves a place.
  // No money moves here: payments are not live until a provider is
  // connected, and the panel says so.
  if (paidBlocked && waitingStatus === 'None') {
    const handleCheckAccess = async () => {
      if (!checkEmail.trim()) {
        setCheckNote(t('pay.email_needed'));
        return;
      }
      setCheckingAccess(true);
      const result: any = await giinApi.getPaidMeeting(meetingId, checkEmail.trim());
      setCheckingAccess(false);
      if (result?.ok && result.paid) {
        setPaidGate(result.paid);
        if (result.paid.ownStatus === 'paid') {
          setPaidEmail(checkEmail.trim().toLowerCase());
          setPaidVerified(true);
          setCheckNote(t('pay.access_confirmed'));
        } else if (result.paid.ownStatus === 'reserved') {
          setCheckNote(t('pay.you_are_reserved'));
        } else {
          setCheckNote(t('pay.no_payment_found_for_email'));
        }
      } else {
        setCheckNote(result?.message || t('pay.could_not_load'));
      }
    };
    const handleReserve = async () => {
      if (!reserveEmail.trim()) {
        setReserveNote(t('pay.email_needed'));
        return;
      }
      setReserving(true);
      const result: any = await giinApi.reservePaidMeeting(meetingId, reserveName.trim() || displayName.trim() || 'Guest', reserveEmail.trim(), reserveMethod);
      setReserving(false);
      if (result?.ok) {
        setReserveNote(result.message || t('pay.reserved'));
      } else {
        setReserveNote(result?.message || t('pay.could_not_register'));
      }
    };
    return (
      <div className="flex-center" style={{ minHeight: '80vh', padding: '2rem' }}>
        <div className="glass-panel" style={{ maxWidth: '450px', width: '100%', padding: '2.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <h2 style={{ fontSize: '1.4rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', margin: 0 }}>
            {meetingDetails?.title || preview?.title || 'Active Video Call'}
          </h2>
          <p style={{ fontSize: '1rem', margin: 0 }}>
            <strong>{t('pay.this_meeting_costs', { v1: formatMoney(paidGate.amountCents, paidGate.currency) })}</strong>
          </p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('pay.not_live_note')}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <label htmlFor="pay-check-email" style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>{t('pay.already_paid_or_granted')}</label>
            <input
              id="pay-check-email"
              type="email"
              value={checkEmail}
              onChange={(e) => setCheckEmail(e.target.value)}
              placeholder={t('pay.email')}
              aria-label={t('pay.email')}
              className="premium-input"
              style={{ padding: '0.6rem 0.75rem' }}
            />
            <button type="button" className="premium-btn premium-btn-primary" style={{ justifyContent: 'center' }} disabled={checkingAccess} {...tapProps('check-access', () => { if (!checkingAccess) void handleCheckAccess(); })}>
              {checkingAccess ? t('common.loading') : t('pay.check_access')}
            </button>
            {checkNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{checkNote}</p>}
          </div>
          <hr style={{ border: 'none', borderBottom: '1px solid var(--border-color)', margin: 0 }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>{t('pay.reserve_your_place')}</span>
            <input
              type="text"
              value={reserveName}
              onChange={(e) => setReserveName(e.target.value)}
              placeholder={t('pay.name')}
              aria-label={t('pay.name')}
              className="premium-input"
              style={{ padding: '0.6rem 0.75rem' }}
            />
            <input
              type="email"
              value={reserveEmail}
              onChange={(e) => setReserveEmail(e.target.value)}
              placeholder={t('pay.email')}
              aria-label={t('pay.email')}
              className="premium-input"
              style={{ padding: '0.6rem 0.75rem' }}
            />
            <select
              value={reserveMethod}
              onChange={(e) => setReserveMethod(e.target.value)}
              aria-label={t('pay.how_would_you_like_to_pay')}
              className="premium-input"
              style={{ height: '44px', padding: '0 0.6rem' }}
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>{t(m.labelKey)}</option>
              ))}
            </select>
            <button type="button" className="premium-btn premium-btn-primary" style={{ justifyContent: 'center' }} disabled={reserving} {...tapProps('reserve', () => { if (!reserving) void handleReserve(); })}>
              {reserving ? t('common.loading') : t('pay.reserve_place')}
            </button>
            {reserveNote && <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{reserveNote}</p>}
          </div>
          <button type="button" {...tapProps('back', onBack)} className="premium-btn premium-btn-secondary" style={{ width: '100%', justifyContent: 'center' }}>
            <ArrowLeft size={16} />
            <span>{t('wait.go_back')}</span>
          </button>
        </div>
      </div>
    );
  }

  // Phase D (38a + 47): the waiting room carries the host's or
  // organisation's brand when one is set, with a small powered-by
  // mark when it is not GiinMeet itself.
  const displayBrandName = preview?.brand?.name || brandName;
  const displayLogoUrl = preview?.brand?.logoUrl || logoUrl;
  const displayAccent = preview?.brand?.accent || undefined;
  const isWhiteLabel = !!preview?.brand && preview.brand.name !== 'GiinMeet';
  const startTimeMs = preview?.time ? new Date(preview.time).getTime() : NaN;
  const countdownText = (() => {
    if (!Number.isFinite(startTimeMs)) return '';
    const diffMin = Math.round((startTimeMs - nowMs) / 60000);
    if (diffMin > 60) return t('wait.starts_in_hours', { v1: Math.floor(diffMin / 60), v2: diffMin % 60 });
    if (diffMin > 0) return t('wait.starts_in_min', { v1: diffMin });
    if (diffMin === 0) return 'Starting now';
    const agoMin = -diffMin;
    if (agoMin < 60) return t('wait.started_min_ago', { v1: agoMin });
    return `Started at ${new Date(startTimeMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  })();

  return (
    <div className="flex-center" style={{ minHeight: '80vh', padding: '2rem' }}>
      <div className="glass-panel" style={{ maxWidth: '450px', width: '100%', padding: '2.5rem', display: 'flex', flexDirection: 'column', gap: '2rem', ...(displayAccent ? { borderTop: `3px solid ${displayAccent}` } : {}) }}>

        {/* Header Title details, workspace brand, then the meeting */}
        <div style={{ textAlign: 'center' }}>
          <img
            src={displayLogoUrl}
            alt={`${displayBrandName} logo`}
            style={{ width: '56px', height: '56px', objectFit: 'contain', borderRadius: '8px', margin: '0 auto 0.5rem', display: 'block' }}
          />
          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.5rem' }}>{displayBrandName}</div>
          {preview?.brand?.slogan && (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>{preview.brand.slogan}</div>
          )}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem', fontWeight: 700, color: displayAccent || 'var(--color-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>
            <Sparkles size={12} />
            <span>{displayBrandName} Security waitroom</span>
          </span>
          <h2 style={{ fontSize: '1.6rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)' }}>
            {meetingDetails?.title || preview?.title || 'Active Video Call'}
          </h2>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>ID: {meetingId.slice(0, 8)}...</span>
          {preview?.welcomeMessage && (
            <p style={{ fontSize: '0.95rem', lineHeight: 1.55, color: 'var(--text-main)', margin: '0.75rem 0 0', padding: '0.75rem 1rem', borderRadius: '8px', borderLeft: `3px solid ${displayAccent || 'var(--color-accent)'}`, backgroundColor: 'var(--bg-app)', textAlign: 'left' }}>
              {preview.welcomeMessage}
            </p>
          )}
          {isWhiteLabel && (
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>{t('wait.powered_by_giinmeet')}</div>
          )}
        </div>

        {/* Phase 7 (E9), webinar registration: optional, never a gate. */}
        {webinarStatus === 'webinar' && (
          <div style={{ padding: '0.9rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
            <h3 style={{ fontSize: '0.95rem', margin: '0 0 0.25rem' }}>{t('web.register_for_webinar')}</h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: '0 0 0.75rem' }}>{t('web.registration_hint')}</p>
            {regDone ? (
              <p role="status" style={{ fontSize: '0.9rem', color: '#10B981', fontWeight: 600, margin: 0 }}>{t('web.registered_thanks')}</p>
            ) : (
              <form onSubmit={handleWebinarRegister} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.85rem', fontWeight: 600 }}>
                  {t('web.registration_name')}
                  <input
                    type="text"
                    className="premium-input"
                    value={regName || displayName || user?.name || ''}
                    onChange={(e) => setRegName(e.target.value)}
                    maxLength={100}
                    required
                    autoComplete="name"
                    style={{ height: '44px' }}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.85rem', fontWeight: 600 }}>
                  {t('web.registration_email')}
                  <input
                    type="email"
                    className="premium-input"
                    value={regEmail || user?.email || ''}
                    onChange={(e) => setRegEmail(e.target.value)}
                    maxLength={200}
                    required
                    autoComplete="email"
                    style={{ height: '44px' }}
                  />
                </label>
                {regError && (
                  <span role="alert" style={{ fontSize: '0.8rem', color: '#EF4444' }}>{regError}</span>
                )}
                <button type="submit" className="premium-btn premium-btn-primary" disabled={regBusy} style={{ justifyContent: 'center', height: '44px' }}>
                  {regBusy ? t('common.loading') : t('web.register')}
                </button>
              </form>
            )}
          </div>
        )}

        <hr style={{ border: 'none', borderBottom: '1px solid var(--border-color)', margin: 0 }} />

        {/* Phase D (38b): agenda preview and countdown, so guests see
            what the meeting is about instead of a blank screen. */}
        {(preview && (preview.agenda.length > 0 || countdownText)) && waitingStatus !== 'Waiting' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.9rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
            {countdownText && (
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: displayAccent || 'var(--text-main)' }}>{countdownText}</span>
            )}
            {preview.agenda.length > 0 && (
              <>
                <span style={{ fontSize: '0.75rem', fontWeight: 900, color: '#FDE68A', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('brief.agenda')}</span>
                <ol style={{ margin: 0, paddingLeft: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
                  {preview.agenda.slice(0, 5).map((item) => (
                    <li key={item.id}>{item.startTime && item.endTime ? `${item.startTime} to ${item.endTime} · ` : ''}{item.text}</li>
                  ))}
                </ol>
                {preview.agenda.length > 5 && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Plus {preview.agenda.length - 5} more items.</span>
                )}
              </>
            )}
            {preview.e2eeEnabled && (
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('wait.end_to_end_encrypted_media')}</span>
            )}
          </div>
        )}

        {/* Step 1: Passcode Verification */}
        {!passcodeValidated && (
          <form onSubmit={handleVerifyPasscode} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.5rem' }}>
                {t('wait.enter_meeting_passcode')}
              </label>
              <input 
                type="text" 
                className="premium-input" 
                placeholder={t('wait.e_g_ab12cd')} 
                value={passcode}
                onChange={(e) => setPasscode(e.target.value.toUpperCase())}
                required
                style={{ textAlign: 'center', letterSpacing: '0.2em', textTransform: 'uppercase', fontSize: '1.25rem', height: '50px' }}
              />
              {passcodeError && (
                <span style={{ display: 'block', fontSize: '0.75rem', color: '#EF4444', marginTop: '0.5rem' }}>
                  {passcodeError}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
              <button type="button" {...tapProps('back', onBack)} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center' }}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="premium-btn premium-btn-primary" style={{ flex: 1, justifyContent: 'center' }}>
                {t('wait.verify_code')}
              </button>
            </div>
          </form>
        )}

        {/* Step 2: Name Entry, only for guests who did not already give a
            name on the pre-join check screen; signed-in users auto-join
            with their account name. */}
        {passcodeValidated && waitingStatus === 'None' && !user?.name && !initialDisplayName && (
          <form onSubmit={handleNameSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.5rem' }}>
                {t('wait.enter_your_display_name')}
              </label>
              <input 
                type="text" 
                className="premium-input" 
                placeholder={t('wait.your_name_e_g_john')} 
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                style={{ height: '46px' }}
              />
              <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                {t('wait.this_is_how_other_participants')}
              </span>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.5rem' }}>
                {t('wait.organisation_optional')}
              </label>
              <input
                type="text"
                className="premium-input"
                placeholder={t('wait.your_company_school_or_church')}
                value={organisation}
                onChange={(e) => setOrganisation(e.target.value)}
                maxLength={80}
                style={{ height: '46px' }}
              />
              <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.4rem' }}>
                {t('wait.shown_as_a_small_badge')}
              </span>
            </div>

            <button type="submit" className="premium-btn premium-btn-accent" style={{ width: '100%', justifyContent: 'center', height: '46px' }}>
              <UserPlus size={18} />
              <span>{t('wait.ask_to_join_meeting')}</span>
            </button>
          </form>
        )}

        {/* Step 3: Waiting in waitroom */}
        {waitingStatus === 'Waiting' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.5rem', textAlign: 'center', padding: '1rem 0' }}>
            <div style={{ position: 'relative' }}>
              <div style={{
                width: '72px',
                height: '72px',
                borderRadius: '50%',
                border: '3px solid var(--border-color)',
                borderTopColor: 'var(--color-secondary)',
                animation: 'spin 1s linear infinite'
              }} />
              <div style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                color: 'var(--color-secondary)'
              }}>
                <CheckCircle size={24} />
              </div>
            </div>

            <div>
              <h3 style={{ fontSize: '1.2rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', marginBottom: '0.5rem' }}>
                {preview?.greenRoom?.enabled && !preview.greenRoom.live ? t('greenroom.lobby_title') : t('wait.waitroom_access_granted')}
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', maxWidth: '300px', lineHeight: 1.45 }}>
                {preview?.greenRoom?.enabled && !preview.greenRoom.live ? t('greenroom.lobby_text') : t('wait.wait_for_host_to_admit')}
              </p>
              {preview?.greenRoom?.enabled && !preview.greenRoom.live && (
                <p role="status" style={{ fontSize: '0.8rem', color: 'var(--text-main)', fontWeight: 600, marginTop: '0.5rem' }}>
                  {t('greenroom.lobby_waiting')}
                </p>
              )}
            </div>

            <div style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {t('wait.connected_as')} <strong style={{ color: 'var(--text-main)' }}>{displayName}</strong>
            </div>

            {countdownText && (
              <div style={{ width: '100%', fontSize: '0.85rem', fontWeight: 700, color: displayAccent || 'var(--text-main)' }}>{countdownText}</div>
            )}

            {preview && preview.agenda.length > 0 && (
              <div style={{ width: '100%', textAlign: 'left', padding: '0.9rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 900, color: '#FDE68A', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('brief.agenda')}</span>
                <ol style={{ margin: '0.4rem 0 0 0', paddingLeft: '1.1rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
                  {preview.agenda.slice(0, 5).map((item) => (
                    <li key={item.id}>{item.startTime && item.endTime ? `${item.startTime} to ${item.endTime} · ` : ''}{item.text}</li>
                  ))}
                </ol>
              </div>
            )}

            {lobbyMessage && (
              <div style={{ width: '100%', textAlign: 'left', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--color-accent)', backgroundColor: 'rgba(59, 130, 246, 0.08)', fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.45 }}>
                <strong>{t('wait.message_from_the_host')}</strong> {lobbyMessage}
              </div>
            )}

            {/* Phase D (38c): knock, one line to the host. */}
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {knockSent ? (
                <span style={{ fontSize: '0.8rem', color: '#10B981', fontWeight: 600 }}>{t('wait.knock_sent_the_host_can')}</span>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <input
                      type="text"
                      value={knockMessage}
                      onChange={(e) => setKnockMessage(e.target.value)}
                      maxLength={140}
                      placeholder={t('wait.knock_one_line_for_example')}
                      className="premium-input"
                      style={{ flex: 1, height: '40px', fontSize: '0.85rem' }}
                    />
                    <button
                      {...tapProps('knock', () => { if (knockMessage.trim()) sendKnock(); })}
                      disabled={!knockMessage.trim()}
                      className="premium-btn premium-btn-secondary"
                      style={{ height: '40px', padding: '0 0.9rem', fontSize: '0.85rem', fontWeight: 700, cursor: knockMessage.trim() ? 'pointer' : 'not-allowed', opacity: knockMessage.trim() ? 1 : 0.5 }}
                    >
                      {t('wait.knock')}
                    </button>
                  </div>
                  {knockError && (
                    <span style={{ fontSize: '0.75rem', color: '#EF4444' }}>{knockError}</span>
                  )}
                </>
              )}
            </div>

            <button type="button" {...tapProps('back', onBack)} className="premium-btn premium-btn-secondary" style={{ width: '100%', justifyContent: 'center' }}>
              {t('wait.leave_waitroom')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
