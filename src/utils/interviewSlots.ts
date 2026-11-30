// Parity Wave J, New 29: interview slot self-scheduling, client side.
//
// The server copy (interview_slots table, /api/interviews/slots) is
// the real one. Until giinmeet_parity_interview_finish.sql has run,
// the server answers NOT_CONFIGURED and everything below keeps an
// on-device copy in localStorage instead, and says so plainly. A local
// pick only moves the time on this device: the interview row on the
// server is only moved by a server pick, so the host sees the pick
// once the setup has run.
//
// Every function here never throws: a failed call returns
// { ok: false, reason } and the caller shows the local copy.
import { giinApi } from '../supabaseClient';

export interface InterviewSlot {
  slotAt: string;
  pickedByName: string;
  pickedAt: string | null;
  serverSaved: boolean;
}

export interface SlotsResult {
  ok: boolean;
  slots: InterviewSlot[];
  picked: InterviewSlot | null;
  serverSaved: boolean;
  notConfigured: boolean;
  scheduledAt: string | null;
  status: string;
  reason?: string;
}

const STORAGE_KEY = 'giinmeet_interview_slots_v1';

type LocalStore = Record<string, InterviewSlot[]>;

function readLocal(): LocalStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as LocalStore) : {};
  } catch (e) {
    return {};
  }
}

function writeLocal(store: LocalStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch (e) {
    /* storage full or unavailable: the server copy still stands */
  }
}

export function loadLocalSlots(interviewId: string): InterviewSlot[] {
  const list = readLocal()[interviewId] || [];
  return [...list].sort((a, b) => a.slotAt.localeCompare(b.slotAt));
}

export function saveLocalSlots(interviewId: string, slots: InterviewSlot[]): void {
  const store = readLocal();
  store[interviewId] = [...slots].sort((a, b) => a.slotAt.localeCompare(b.slotAt));
  writeLocal(store);
}

const toLocal = (slots: any[]): InterviewSlot[] =>
  (slots || []).map((s: any) => ({
    slotAt: String(s.slotAt || ''),
    pickedByName: String(s.pickedByName || ''),
    pickedAt: s.pickedAt || null,
    serverSaved: true,
  }));

const pickOf = (slots: InterviewSlot[]): InterviewSlot | null =>
  slots.find((s) => !!s.pickedAt) || null;

export async function getSlots(
  interviewId: string,
  opts: { token?: string; accessToken?: string } = {},
): Promise<SlotsResult> {
  const local = loadLocalSlots(interviewId);
  try {
    const res: any = await giinApi.interviewSlotsGet(interviewId, opts);
    if (res && res.ok) {
      const slots = toLocal(res.slots);
      saveLocalSlots(interviewId, slots);
      return {
        ok: true, slots, picked: pickOf(slots), serverSaved: true,
        notConfigured: false, scheduledAt: res.scheduledAt || null, status: res.status || '',
      };
    }
    if (res && res.reason === 'NOT_CONFIGURED') {
      return {
        ok: true, slots: local, picked: pickOf(local), serverSaved: false,
        notConfigured: true, scheduledAt: null, status: '',
      };
    }
    return {
      ok: false, slots: local, picked: pickOf(local), serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(res?.reason || res?.message || 'Slots could not be loaded.'),
    };
  } catch (e: any) {
    return {
      ok: false, slots: local, picked: pickOf(local), serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(e?.message || e),
    };
  }
}

export async function offerSlots(
  interviewId: string,
  accessToken: string,
  slotAts: string[],
): Promise<SlotsResult> {
  const local: InterviewSlot[] = slotAts.map((slotAt) => ({ slotAt, pickedByName: '', pickedAt: null, serverSaved: false }));
  try {
    const res: any = await giinApi.interviewSlotsPost('offer', { accessToken, interviewId, slots: slotAts });
    if (res && res.ok) {
      const slots = toLocal(res.slots);
      saveLocalSlots(interviewId, slots);
      return {
        ok: true, slots, picked: pickOf(slots), serverSaved: true,
        notConfigured: false, scheduledAt: null, status: '',
      };
    }
    if (res && res.reason === 'NOT_CONFIGURED') {
      saveLocalSlots(interviewId, local);
      return {
        ok: true, slots: local, picked: null, serverSaved: false,
        notConfigured: true, scheduledAt: null, status: '',
      };
    }
    return {
      ok: false, slots: loadLocalSlots(interviewId), picked: null, serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(res?.reason || res?.message || 'Those times could not be saved.'),
    };
  } catch (e: any) {
    return {
      ok: false, slots: loadLocalSlots(interviewId), picked: null, serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(e?.message || e),
    };
  }
}

export async function pickSlot(
  interviewId: string,
  token: string,
  candidateName: string,
  slotAt: string,
): Promise<SlotsResult> {
  try {
    const res: any = await giinApi.interviewSlotsPost('pick', { interviewId, token, slot: slotAt });
    if (res && res.ok) {
      const slots = toLocal(res.slots);
      saveLocalSlots(interviewId, slots);
      return {
        ok: true, slots, picked: pickOf(slots), serverSaved: true,
        notConfigured: false, scheduledAt: res.scheduledAt || slotAt, status: '',
      };
    }
    if (res && res.reason === 'NOT_CONFIGURED') {
      const slots = loadLocalSlots(interviewId).map((s) => ({
        ...s,
        pickedByName: s.slotAt === slotAt ? candidateName : '',
        pickedAt: s.slotAt === slotAt ? new Date().toISOString() : null,
        serverSaved: false,
      }));
      saveLocalSlots(interviewId, slots);
      return {
        ok: true, slots, picked: pickOf(slots), serverSaved: false,
        notConfigured: true, scheduledAt: slotAt, status: '',
      };
    }
    return {
      ok: false, slots: loadLocalSlots(interviewId), picked: null, serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(res?.reason || res?.message || 'That time could not be booked.'),
    };
  } catch (e: any) {
    return {
      ok: false, slots: loadLocalSlots(interviewId), picked: null, serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(e?.message || e),
    };
  }
}

export async function clearPick(
  interviewId: string,
  accessToken: string,
): Promise<SlotsResult> {
  try {
    const res: any = await giinApi.interviewSlotsPost('clear', { accessToken, interviewId });
    if (res && res.ok) {
      const slots = toLocal(res.slots);
      saveLocalSlots(interviewId, slots);
      return {
        ok: true, slots, picked: null, serverSaved: true,
        notConfigured: false, scheduledAt: null, status: '',
      };
    }
    if (res && res.reason === 'NOT_CONFIGURED') {
      const slots = loadLocalSlots(interviewId).map((s) => ({ ...s, pickedByName: '', pickedAt: null, serverSaved: false }));
      saveLocalSlots(interviewId, slots);
      return {
        ok: true, slots, picked: null, serverSaved: false,
        notConfigured: true, scheduledAt: null, status: '',
      };
    }
    return {
      ok: false, slots: loadLocalSlots(interviewId), picked: null, serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(res?.reason || res?.message || 'The pick could not be cleared.'),
    };
  } catch (e: any) {
    return {
      ok: false, slots: loadLocalSlots(interviewId), picked: null, serverSaved: false,
      notConfigured: false, scheduledAt: null, status: '', reason: String(e?.message || e),
    };
  }
}
