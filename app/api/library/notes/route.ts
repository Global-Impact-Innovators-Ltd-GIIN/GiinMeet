// Phase C1 (28), meeting notes (the library), extended with private
// notes and editing.
//
// GET ?meetingId=...&accessToken=...&participantRowId=...
//   Notes for one meeting, host or admitted participant only (signed-in
//   users and guests). Shared notes go to everyone who can read the
//   meeting. A private note goes ONLY to the person who wrote it: the
//   route filters server-side, so a private note never leaves the
//   server for anyone else. Each note carries mine (this caller wrote
//   it) and the caller gets isHost.
// POST { meetingId, accessToken?, participantRowId?, body, visibility? }
//   Add a note. visibility is 'shared' (default, everyone in the
//   meeting can read it) or 'private' (only the writer can read it).
//   Body is plain text, capped at 5000 chars. A guest's note stores
//   their participant row id as author_key, because guests have no
//   auth account. A private note is never stored as shared: when the
//   database setup is missing, a private add fails with
//   NOT_CONFIGURED instead of being saved where others can read it.
// PATCH { meetingId, id, body, accessToken?, participantRowId? }
//   Edit a note: the person who wrote it, or the host for a shared
//   note only. The host can never edit another person's private note.
//   Updates the text, the edit time and the last editor's name.
// DELETE ?meetingId=...&id=...&accessToken=...&participantRowId=...
//   Delete the caller's own note, or any shared note when the caller
//   is the host. The host can never delete another person's private
//   note. A note is one row, last write wins; full conflict-free
//   merging is out of scope, the editor name and time are shown.
// Rate limited; every value validated server-side. No AI anywhere.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';
import { resolveC2bCaller, type C2bCaller } from '../../_lib/c2b';

const NOT_CONFIGURED_MSG = 'Notes need the database setup first (run giinmeet_notes.sql).';
const FULL_COLUMNS = 'id, body, visibility, user_id, author_key, author_name, updated_by_name, created_at, updated_at';
const OLD_COLUMNS = 'id, body, user_id, created_at, updated_at';

function isMine(note: any, caller: C2bCaller): boolean {
  if (caller.userId && note.user_id && note.user_id === caller.userId) return true;
  if (caller.participantRowId && note.author_key && note.author_key === caller.participantRowId) return true;
  return false;
}

function canSee(note: any, caller: C2bCaller): boolean {
  if ((note.visibility || 'shared') === 'shared') return true;
  return isMine(note, caller);
}

function toNote(note: any, caller: C2bCaller): any {
  return {
    id: note.id,
    body: note.body,
    visibility: note.visibility || 'shared',
    author_name: note.author_name || null,
    updated_by_name: note.updated_by_name || null,
    created_at: note.created_at,
    updated_at: note.updated_at,
    mine: isMine(note, caller),
  };
}

async function loadNotes(admin: any, meetingId: string): Promise<{ notes: any[] | null; configured: boolean }> {
  const { data, error } = await admin
    .from('meeting_notes')
    .select(FULL_COLUMNS)
    .eq('meeting_id', meetingId)
    .order('created_at', { ascending: true });
  if (!error) return { notes: data || [], configured: true };
  // The new columns are not there yet (giinmeet_notes.sql not run):
  // fall back to the old columns, every note is shared by definition.
  const retry = await admin
    .from('meeting_notes')
    .select(OLD_COLUMNS)
    .eq('meeting_id', meetingId)
    .order('created_at', { ascending: true });
  if (retry.error) return { notes: null, configured: false };
  return { notes: (retry.data || []).map((n: any) => ({ ...n, visibility: 'shared', author_key: null })), configured: true };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'library-notes', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const accessToken = req.nextUrl.searchParams.get('accessToken') || undefined;
    const participantRowId = req.nextUrl.searchParams.get('participantRowId') || undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity(
        'SERVER_MISCONFIGURED',
        'The video service is not configured on this server.',
        500,
      );
    }
    const caller = await resolveC2bCaller(admin, meetingId, { accessToken, participantRowId });
    if (!caller) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in or join the meeting to read its notes.', 401);
    }
    const { notes, configured } = await loadNotes(admin, meetingId);
    if (!configured || notes === null) {
      return jsonWithSecurity({
        ok: false,
        reason: 'NOT_CONFIGURED',
        message: 'Notes need the Phase C1 database setup first (run giinmeet_phaseC1.sql).',
      });
    }
    const visible = notes.filter((n) => canSee(n, caller)).map((n) => toNote(n, caller));
    return jsonWithSecurity({ ok: true, notes: visible, isHost: caller.isHost });
  } catch (err) {
    return internalError('Library Notes API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'library-notes', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    const noteBody = cleanText(body.body, 5000);
    const visibility = body.visibility === 'private' ? 'private' : 'shared';
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    if (!noteBody) {
      return errorWithSecurity('BAD_REQUEST', 'Write the note first.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity(
        'SERVER_MISCONFIGURED',
        'The video service is not configured on this server.',
        500,
      );
    }
    const caller = await resolveC2bCaller(admin, meetingId, body);
    if (!caller) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in or join the meeting to add a note.', 401);
    }
    const row: Record<string, unknown> = {
      meeting_id: meetingId,
      user_id: caller.userId || null,
      author_key: caller.userId ? null : caller.participantRowId,
      author_name: caller.name,
      updated_by_name: caller.name,
      visibility,
      body: noteBody,
    };
    let { data, error } = await admin
      .from('meeting_notes')
      .insert([row])
      .select(FULL_COLUMNS)
      .maybeSingle();
    if (error) {
      // Old database (giinmeet_notes.sql not run): a shared note can
      // still be saved the old way, but a private note must never be
      // stored where others can read it, so it fails instead.
      if (visibility === 'private') {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED_MSG });
      }
      const retry = await admin
        .from('meeting_notes')
        .insert([{ meeting_id: meetingId, user_id: caller.userId, body: noteBody }])
        .select(OLD_COLUMNS)
        .maybeSingle();
      if (retry.error || !retry.data) {
        return jsonWithSecurity({
          ok: false,
          reason: 'NOT_CONFIGURED',
          message: 'Notes need the Phase C1 database setup first (run giinmeet_phaseC1.sql).',
        });
      }
      data = { ...retry.data, visibility: 'shared', author_key: null };
      error = null;
    }
    if (error || !data) {
      return jsonWithSecurity({
        ok: false,
        reason: 'NOT_CONFIGURED',
        message: 'Notes need the Phase C1 database setup first (run giinmeet_phaseC1.sql).',
      });
    }
    return jsonWithSecurity({ ok: true, note: toNote(data, caller) });
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That note is too large.', 413);
    }
    return internalError('Library Notes API', err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'library-notes', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    const id = body.id as string | undefined;
    const noteBody = cleanText(body.body, 5000);
    if (!isUuid(meetingId) || !isUuid(id)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid note is required.', 400);
    }
    if (!noteBody) {
      return errorWithSecurity('BAD_REQUEST', 'Write the note first.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity(
        'SERVER_MISCONFIGURED',
        'The video service is not configured on this server.',
        500,
      );
    }
    const caller = await resolveC2bCaller(admin, meetingId, body);
    if (!caller) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in or join the meeting to edit a note.', 401);
    }
    const { data: existing, error: loadError } = await admin
      .from('meeting_notes')
      .select(FULL_COLUMNS)
      .eq('id', id)
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (loadError || !existing) {
      // Old database (giinmeet_notes.sql not run): the note exists but
      // the new columns do not, so editing needs the setup first.
      const old = await admin
        .from('meeting_notes')
        .select(OLD_COLUMNS)
        .eq('id', id)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!old.error && old.data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED_MSG });
      }
      return errorWithSecurity('NOT_FOUND', 'That note could not be found.', 404);
    }
    const own = isMine(existing, caller);
    const hostShared = caller.isHost && (existing.visibility || 'shared') === 'shared';
    if (!own && !hostShared) {
      return errorWithSecurity('FORBIDDEN', 'Only the person who wrote this note can edit it.', 403);
    }
    const { data, error } = await admin
      .from('meeting_notes')
      .update({ body: noteBody, updated_at: new Date().toISOString(), updated_by_name: caller.name })
      .eq('id', id)
      .eq('meeting_id', meetingId)
      .select(FULL_COLUMNS)
      .maybeSingle();
    if (error || !data) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: NOT_CONFIGURED_MSG });
    }
    return jsonWithSecurity({ ok: true, note: toNote(data, caller) });
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That note is too large.', 413);
    }
    return internalError('Library Notes API', err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'library-notes', 30, 60 * 1000);
    if (limited) return limited;
    const contentType = req.headers.get('content-type') || '';
    let meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    let id = req.nextUrl.searchParams.get('id') || '';
    let accessToken = req.nextUrl.searchParams.get('accessToken') || undefined;
    let participantRowId = req.nextUrl.searchParams.get('participantRowId') || undefined;
    if (contentType.includes('application/json')) {
      const body = await readJsonBody(req).catch(() => ({} as any));
      meetingId = (body.meetingId as string) || meetingId;
      id = (body.id as string) || id;
      accessToken = (body.accessToken as string) || accessToken;
      participantRowId = (body.participantRowId as string) || participantRowId;
    }
    if (!isUuid(meetingId) || !isUuid(id)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid note is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity(
        'SERVER_MISCONFIGURED',
        'The video service is not configured on this server.',
        500,
      );
    }
    const caller = await resolveC2bCaller(admin, meetingId, { accessToken, participantRowId });
    if (!caller) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in or join the meeting to delete a note.', 401);
    }
    const { data: existing, error: loadError } = await admin
      .from('meeting_notes')
      .select('id, visibility, user_id, author_key')
      .eq('id', id)
      .eq('meeting_id', meetingId)
      .maybeSingle();
    let note = existing;
    if (loadError || !note) {
      // Old database (giinmeet_notes.sql not run): fall back to the old
      // columns, the note is shared by definition.
      const old = await admin
        .from('meeting_notes')
        .select('id, user_id')
        .eq('id', id)
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (old.error || !old.data) {
        return errorWithSecurity('NOT_FOUND', 'That note could not be found.', 404);
      }
      note = { ...old.data, visibility: 'shared', author_key: null };
    }
    const own = isMine(note, caller);
    const hostShared = caller.isHost && (note.visibility || 'shared') === 'shared';
    if (!own && !hostShared) {
      return errorWithSecurity('FORBIDDEN', 'Only the person who wrote this note can delete it.', 403);
    }
    const { error } = await admin.from('meeting_notes').delete().eq('id', id).eq('meeting_id', meetingId);
    if (error) {
      return errorWithSecurity('DB_ERROR', 'That note could not be deleted.', 500);
    }
    return jsonWithSecurity({ ok: true });
  } catch (err) {
    return internalError('Library Notes API', err);
  }
}
