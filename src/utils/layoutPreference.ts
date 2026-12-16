// Remember how a person likes to see the meeting (grid, speaker, side by
// side, focus) between meetings, on this device only.
//
// Only a deliberate tap on the layout button is saved. The room also
// changes layout by itself (pinning a video, a host spotlight); those
// automatic moves are never saved, so they cannot overwrite what the
// person chose.

export type MeetingLayoutMode = 'grid' | 'speaker' | 'side' | 'focus';

export const LAYOUT_PREF_KEY = 'giin_layout_pref';

const VALID: MeetingLayoutMode[] = ['grid', 'speaker', 'side', 'focus'];

// Anything unexpected (missing, corrupted, edited by hand) means grid.
export function parseLayoutPreference(raw: unknown): MeetingLayoutMode {
  return typeof raw === 'string' && (VALID as string[]).includes(raw) ? (raw as MeetingLayoutMode) : 'grid';
}

export function readLayoutPreference(storage: Pick<Storage, 'getItem'> | null | undefined): MeetingLayoutMode {
  try {
    return parseLayoutPreference(storage ? storage.getItem(LAYOUT_PREF_KEY) : null);
  } catch {
    return 'grid';
  }
}

export function saveLayoutPreference(storage: Pick<Storage, 'setItem'> | null | undefined, mode: MeetingLayoutMode): void {
  try {
    if (storage && (VALID as string[]).includes(mode)) storage.setItem(LAYOUT_PREF_KEY, mode);
  } catch {
    // Private mode or a full disk: the choice still applies for this meeting.
  }
}
