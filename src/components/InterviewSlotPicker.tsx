// Parity Wave J, New 29: candidate self-scheduling, one picker used
// in both places.
//
// Candidate mode (invite link, no sign-in): shows only the times the
// interviewer offered, the candidate picks one, and the interview
// moves to that time. The candidate never sees any other time.
// Host mode (signed-in host): shows the offered times and the
// candidate's pick, offers new times, and can clear the pick.
//
// Until giinmeet_parity_interview_finish.sql has run, the picker
// works from the on-device copy and says so plainly.
import React, { useEffect, useState } from 'react';
import { Calendar, Check, CheckCircle2, Clock, Loader2, Plus, X } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import {
  clearPick, getSlots, offerSlots, pickSlot,
  type InterviewSlot,
} from '../utils/interviewSlots';

interface InterviewSlotPickerProps {
  interviewId: string;
  interviewTitle: string;
  roleTitle?: string;
  durationMinutes: number;
  mode: 'candidate' | 'host';
  token?: string;
  candidateName?: string;
  onPicked?: (slotAt: string) => void;
}

export const InterviewSlotPicker: React.FC<InterviewSlotPickerProps> = ({
  interviewId, interviewTitle, roleTitle, durationMinutes, mode, token, candidateName, onPicked,
}) => {
  const [slots, setSlots] = useState<InterviewSlot[]>([]);
  const [picked, setPicked] = useState<InterviewSlot | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selected, setSelected] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [changing, setChanging] = useState(false);
  // Host offer form: one datetime input, added to the draft list.
  const [draftSlots, setDraftSlots] = useState<string[]>([]);
  const [draftInput, setDraftInput] = useState('');

  const load = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const opts: { token?: string; accessToken?: string } = {};
      if (mode === 'candidate' && token) opts.token = token;
      if (mode === 'host') {
        const sessionToken = await giinApi.interviewSessionToken();
        if (sessionToken) opts.accessToken = sessionToken;
      }
      const res = await getSlots(interviewId, opts);
      setSlots(res.slots);
      // Time-choice button in the invite email: it opens the
      // pre-room with that time preselected, the candidate still
      // confirms here, so a mail scanner cannot book by prefetch.
      if (mode === 'candidate') {
        const hashSlot = new URLSearchParams(window.location.hash.split('?')[1] || '').get('slot');
        if (hashSlot) {
          const match = res.slots.find((slot) => new Date(slot.slotAt).toISOString() === new Date(hashSlot).toISOString());
          if (match && !res.picked) setSelected(match.slotAt);
        }
      }
      setPicked(res.picked);
      setNotConfigured(res.notConfigured);
      if (!res.ok) setErrorMsg(res.reason || t('interview.could_not_load_slots'));
      if (mode === 'host') setDraftSlots(res.slots.map((s) => s.slotAt.slice(0, 16)));
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_load_slots'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [interviewId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fmtSlot = (iso: string) => {
    try {
      return new Date(iso).toLocaleString();
    } catch (e) {
      return iso;
    }
  };

  const confirmPick = async () => {
    if (!selected || !token) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await pickSlot(interviewId, token, candidateName || '', selected);
      if (!res.ok) throw new Error(res.reason || t('interview.could_not_book_slot'));
      setSlots(res.slots);
      setPicked(res.picked);
      setNotConfigured(res.notConfigured);
      setConfirmed(true); setChanging(false);
      if (onPicked) onPicked(selected);
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_book_slot'));
    } finally {
      setBusy(false);
    }
  };

  const saveOffer = async () => {
    if (draftSlots.length < 2) {
      setErrorMsg(t('interview.offer_at_least_two_times'));
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const sessionToken = await giinApi.interviewSessionToken();
      if (!sessionToken) throw new Error(t('interview.sign_in_to_see_interviews'));
      const res = await offerSlots(interviewId, sessionToken, draftSlots.map((d) => new Date(d).toISOString()));
      if (!res.ok) throw new Error(res.reason || t('interview.could_not_offer_times'));
      setSlots(res.slots);
      setPicked(res.picked);
      setNotConfigured(res.notConfigured);
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_offer_times'));
    } finally {
      setBusy(false);
    }
  };

  const clearPicked = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const sessionToken = await giinApi.interviewSessionToken();
      if (!sessionToken) throw new Error(t('interview.sign_in_to_see_interviews'));
      const res = await clearPick(interviewId, sessionToken);
      if (!res.ok) throw new Error(res.reason || t('interview.could_not_offer_times'));
      setSlots(res.slots);
      setPicked(null);
      setNotConfigured(res.notConfigured);
    } catch (e: any) {
      setErrorMsg(e?.message || t('interview.could_not_offer_times'));
    } finally {
      setBusy(false);
    }
  };

  const addDraft = () => {
    if (!draftInput) return;
    const iso = new Date(draftInput).toISOString();
    if (new Date(iso).getTime() < Date.now()) {
      setErrorMsg(t('interview.offer_at_least_two_times'));
      return;
    }
    if (draftSlots.some((d) => new Date(d).toISOString() === iso)) return;
    if (draftSlots.length >= 10) return;
    setDraftSlots((prev) => [...prev, draftInput].sort());
    setDraftInput('');
    setErrorMsg('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
        <Calendar size={16} /> {picked && !changing ? t('interview.slot_confirmed') : t('interview.pick_your_time')}
      </div>
      <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {interviewTitle}{roleTitle ? ` · ${roleTitle}` : ''} · {durationMinutes} {t('interview.minutes')}
      </span>
      {notConfigured && (
        <span style={{ fontSize: '0.8rem', color: '#D97706', lineHeight: 1.5 }}>
          {t('interview.slots_saved_on_this_device')}
        </span>
      )}
      {loading && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> {t('interview.loading_interviews')}
        </span>
      )}
      {errorMsg && <span style={{ fontSize: '0.85rem', color: '#EF4444' }}>{errorMsg}</span>}

      {!loading && mode === 'candidate' && (
        <>
          {slots.length === 0 ? (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              {t('interview.no_times_offered_yet')}
            </span>
          ) : (
            <>
              {(!picked || changing) && (
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {t('interview.pick_time_intro')}
              </span>
              )}
              {picked && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.9rem', color: '#10B981', fontWeight: 600 }}>
                  <CheckCircle2 size={16} /> {t('interview.slot_confirmed')}
                </span>
              )}
              {picked && (
                <span style={{ fontSize: '0.85rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                  {t('interview.slot_confirmed_detail', { v1: fmtSlot(picked.slotAt) })}
                </span>
              )}
              {(!picked || changing) && (<div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {slots.map((s) => {
                  const taken = !!s.pickedAt && !(picked && picked.slotAt === s.slotAt);
                  const isPicked = !!picked && picked.slotAt === s.slotAt;
                  const isSelected = selected === s.slotAt;
                  return (
                    <button
                      key={s.slotAt}
                      type="button"
                      disabled={taken || busy}
                      onClick={() => { setSelected(s.slotAt); setConfirmed(false); }}
                      style={{
                        display: 'flex', gap: '0.6rem', alignItems: 'center', textAlign: 'left',
                        padding: '0.7rem 0.9rem', borderRadius: '8px', cursor: taken ? 'not-allowed' : 'pointer',
                        border: `1px solid ${isSelected || isPicked ? 'var(--color-secondary)' : 'var(--border-color)'}`,
                        backgroundColor: isSelected || isPicked ? 'rgba(59, 130, 246, 0.08)' : 'transparent',
                        color: 'var(--text-main)', fontSize: '0.9rem', opacity: taken ? 0.55 : 1,
                      }}
                    >
                      <Clock size={16} />
                      <span style={{ flex: 1 }}>{fmtSlot(s.slotAt)}</span>
                      <span style={{ fontSize: '0.8rem', color: isPicked ? '#10B981' : 'var(--text-muted)', fontWeight: 700 }}>
                        {isPicked ? t('interview.slot_confirmed') : taken ? t('interview.picked_by_candidate') : t('interview.free_slot')}
                      </span>
                      {(isSelected || isPicked) && <Check size={16} color="#10B981" />}
                    </button>
                  );
                })}
              </div>)}
              {(!picked || confirmed === false) && selected && (!picked || selected !== picked.slotAt) && (
                <button
                  type="button"
                  onClick={confirmPick}
                  disabled={busy}
                  className="premium-btn premium-btn-primary"
                  style={{ justifyContent: 'center', height: '44px' }}
                >
                  {busy ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Check size={16} />}
                  <span>{t('interview.confirm_this_slot')}</span>
                </button>
              )}
              {picked && !changing && (
                <button type="button" onClick={() => setChanging(true)} className="premium-btn premium-btn-secondary" style={{ justifyContent: 'center', height: '44px' }}>
                  {t('interview.change_your_time')}
                </button>
              )}
            </>
          )}
        </>
      )}

      {!loading && mode === 'host' && (
        <>
          {picked ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.9rem', color: '#10B981', fontWeight: 600 }}>
              <CheckCircle2 size={16} /> {t('interview.picked_slot', { v1: `${fmtSlot(picked.slotAt)} (${picked.pickedByName})` })}
            </span>
          ) : (
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              {t('interview.no_pick_yet')}
            </span>
          )}
          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {t('interview.offer_times')}
          </span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {t('interview.candidate_pick_hint')}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input
              type="datetime-local"
              value={draftInput}
              onChange={(e) => setDraftInput(e.target.value)}
              className="premium-input"
              style={{ flex: 1, minWidth: '200px', height: '40px' }}
              aria-label={t('interview.add_a_time')}
            />
            <button type="button" onClick={addDraft} disabled={!draftInput || draftSlots.length >= 10} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 0.9rem' }}>
              <Plus size={15} /> {t('interview.add_a_time')}
            </button>
          </div>
          {draftSlots.map((d) => (
            <div key={d} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem', color: 'var(--text-main)' }}>
              <Clock size={14} />
              <span style={{ flex: 1 }}>{fmtSlot(new Date(d).toISOString())}</span>
              <button
                type="button"
                onClick={() => setDraftSlots((prev) => prev.filter((x) => x !== d))}
                className="premium-btn premium-btn-secondary"
                style={{ height: '32px', padding: '0 0.6rem' }}
                aria-label={t('interview.remove_time')}
              >
                <X size={14} />
              </button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={saveOffer} disabled={busy || draftSlots.length < 2} className="premium-btn premium-btn-primary" style={{ height: '40px', padding: '0 1rem', fontSize: '0.85rem' }}>
              {busy ? <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> : <Check size={15} />} {t('interview.offer_times')}
            </button>
            {picked && (
              <button type="button" onClick={clearPicked} disabled={busy} className="premium-btn premium-btn-secondary" style={{ height: '40px', padding: '0 1rem', fontSize: '0.85rem' }}>
                {t('interview.clear_pick')}
              </button>
            )}
          </div>
          {slots.length > 0 && (
            <span style={{ fontSize: '0.8rem', color: '#10B981' }}>{t('interview.times_offered')}</span>
          )}
        </>
      )}
    </div>
  );
};
