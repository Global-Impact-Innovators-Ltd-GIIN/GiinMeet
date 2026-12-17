// Phase 7 (E3), live interpretation channels (HUMAN interpreters only).
//
// One interpreter per language per meeting (Kinyarwanda, French,
// English), like the UN: each listener picks the language channel
// they hear. The interpreter speaks on their normal microphone;
// listeners who pick a channel hear that interpreter only, because
// the app mutes the other voices for them. Every interpreter always
// hears the original room, so they can keep interpreting.
//
// This extends the Phase C2b single channel, it does not replace
// it. The old meeting_interpretation row is still read as a
// fallback (one channel) until giinmeet_phase7_interpretation.sql
// runs, and the old 'set' / 'stop' actions still work: 'set' also
// mirrors its channel into the new table, 'stop' stops every
// channel. No AI translation service is wired in here, and no paid
// service: these are human beings interpreting, chosen by the host.
//
// GET ?meetingId=...&participantRowId=...
//   The live channels (or active: false when none). Legacy fields
//   interpreterKey / interpreterName / interpreterLang carry the
//   first channel, so the old single-channel clients keep working.
// POST { meetingId, accessToken?, participantRowId?, action, ... }
//   action 'set' ......... { interpreterKey, lang } .. legacy, host
//          picks one interpreter and language (mirrored to channels).
//   action 'stop' ........ host stops every channel.
//   action 'set-channel' . { interpreterKey, interpreterLang } ..
//          host adds (or replaces) the channel for one language.
//   action 'stop-channel'  { interpreterLang } .. host stops one
//          language channel only.
//   action 'stop-all' .... host stops every channel.
// Only the host may set or stop anything. Rate limited per IP.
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
import { isAdmittedKey, nameForKey, resolveC2bCaller } from '../../_lib/c2b';
import { bearerToken } from '../../_lib/bearer';

const TABLE_MISSING = 'Interpretation needs the Phase C2b database setup first (run giinmeet_phaseC2b.sql).';
const CHANNELS_MISSING = 'Interpretation channels need the Phase 7 database setup first (run giinmeet_phase7_interpretation.sql).';
const LANGS = new Set(['en', 'fr', 'rw']);

type ChannelRow = { interpreter_key: string; interpreter_name: string; interpreter_lang: string; active: boolean };

function channelJson(row: ChannelRow) {
  return { interpreterKey: row.interpreter_key, interpreterName: row.interpreter_name, interpreterLang: row.interpreter_lang };
}

// The live channels: the new per-language table when it exists,
// otherwise the legacy single row as one channel. Returns null
// when neither table can be read.
async function readChannels(admin: any, meetingId: string): Promise<{ channels: ChannelRow[]; channelsTable: boolean } | null> {
  const { data, error } = await admin
    .from('meeting_interpretation_channels')
    .select('interpreter_key, interpreter_name, interpreter_lang, active')
    .eq('meeting_id', meetingId)
    .eq('active', true)
    .order('interpreter_lang', { ascending: true });
  if (!error) {
    const rows = (data || []) as ChannelRow[];
    if (rows.length > 0) return { channels: rows, channelsTable: true };
    // New table exists but is empty: the legacy row, if active,
    // is still a live channel (meetings started before Phase 7).
    const legacy = await admin
      .from('meeting_interpretation')
      .select('interpreter_key, interpreter_name, interpreter_lang, active')
      .eq('meeting_id', meetingId)
      .maybeSingle();
    if (!legacy.error && legacy.data && (legacy.data as any).active) {
      return { channels: [legacy.data as ChannelRow], channelsTable: true };
    }
    return { channels: [], channelsTable: true };
  }
  const legacy = await admin
    .from('meeting_interpretation')
    .select('interpreter_key, interpreter_name, interpreter_lang, active')
    .eq('meeting_id', meetingId)
    .maybeSingle();
  if (legacy.error) return null;
  if (!legacy.data || !(legacy.data as any).active) return { channels: [], channelsTable: false };
  return { channels: [legacy.data as ChannelRow], channelsTable: false };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interpretation', 60, 60 * 1000);
    if (limited) return limited;
    const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
    const accessToken = bearerToken(req) || undefined;
    const participantRowId = req.nextUrl.searchParams.get('participantRowId') || undefined;
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const caller = await resolveC2bCaller(admin, meetingId, { accessToken, participantRowId });
    if (!caller) {
      return errorWithSecurity('UNAUTHORIZED', 'Join the meeting to use interpretation.', 401);
    }
    const read = await readChannels(admin, meetingId);
    if (!read) {
      return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
    }
    if (read.channels.length === 0) {
      return jsonWithSecurity({ ok: true, active: false, channels: [] });
    }
    const first = read.channels[0];
    return jsonWithSecurity({
      ok: true,
      active: true,
      channels: read.channels.map(channelJson),
      interpreterKey: first.interpreter_key,
      interpreterName: first.interpreter_name,
      interpreterLang: first.interpreter_lang,
    });
  } catch (err) {
    return internalError('Interpretation API', err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'interpretation', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    const action = cleanText(body.action, 20);
    if (!isUuid(meetingId)) {
      return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);
    }
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const caller = await resolveC2bCaller(admin, meetingId, body);
    if (!caller || !caller.isHost) {
      return errorWithSecurity('FORBIDDEN', 'Only the host can set the interpreter.', 403);
    }

    if (action === 'stop' || action === 'stop-all') {
      await admin
        .from('meeting_interpretation')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('meeting_id', meetingId);
      // Best effort: the channels table may not exist yet (Phase 7
      // SQL not run). A missing table must not fail the legacy stop.
      await admin
        .from('meeting_interpretation_channels')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('meeting_id', meetingId);
      return jsonWithSecurity({ ok: true, active: false, channels: [] });
    }

    if (action === 'stop-channel') {
      const lang = cleanText(body.interpreterLang, 4);
      if (!LANGS.has(lang)) {
        return errorWithSecurity('BAD_REQUEST', 'Pick a language: English, French or Kinyarwanda.', 400);
      }
      const { error } = await admin
        .from('meeting_interpretation_channels')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('meeting_id', meetingId)
        .eq('interpreter_lang', lang);
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: CHANNELS_MISSING });
      }
      // If the legacy row was that same language, stop it too so the
      // fallback never resurrects the channel.
      const legacy = await admin
        .from('meeting_interpretation')
        .select('interpreter_lang, active')
        .eq('meeting_id', meetingId)
        .maybeSingle();
      if (!legacy.error && legacy.data && (legacy.data as any).active && (legacy.data as any).interpreter_lang === lang) {
        await admin
          .from('meeting_interpretation')
          .update({ active: false, updated_at: new Date().toISOString() })
          .eq('meeting_id', meetingId);
      }
      const read = await readChannels(admin, meetingId);
      const channels = read ? read.channels.map(channelJson) : [];
      return jsonWithSecurity({ ok: true, active: channels.length > 0, channels });
    }

    if (action === 'set' || action === 'set-channel') {
      const interpreterKey = cleanText(body.interpreterKey, 64);
      const lang = cleanText(body.interpreterLang, 4);
      if (!interpreterKey || interpreterKey === caller.key) {
        return errorWithSecurity('BAD_REQUEST', 'Pick someone else in the meeting to interpret.', 400);
      }
      if (!LANGS.has(lang)) {
        return errorWithSecurity('BAD_REQUEST', 'Pick a language: English, French or Kinyarwanda.', 400);
      }
      if (!(await isAdmittedKey(admin, meetingId!, interpreterKey))) {
        return errorWithSecurity('NOT_FOUND', 'That person is not in this meeting.', 404);
      }
      const name = (await nameForKey(admin, meetingId!, interpreterKey)) || 'Interpreter';
      if (action === 'set-channel') {
        const { error } = await admin.from('meeting_interpretation_channels').upsert(
          [
            {
              meeting_id: meetingId,
              interpreter_key: interpreterKey,
              interpreter_name: name,
              interpreter_lang: lang,
              active: true,
              updated_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'meeting_id,interpreter_lang' },
        );
        if (error) {
          return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: CHANNELS_MISSING });
        }
        return jsonWithSecurity({ ok: true, active: true, interpreterKey, interpreterName: name, interpreterLang: lang });
      }
      // Legacy 'set': keep the old single row working, and mirror
      // the channel into the new table so the multi-channel panel
      // sees it. The mirror is best effort when the Phase 7 SQL
      // has not run yet.
      const { error } = await admin.from('meeting_interpretation').upsert(
        [
          {
            meeting_id: meetingId,
            interpreter_key: interpreterKey,
            interpreter_name: name,
            interpreter_lang: lang,
            active: true,
            updated_at: new Date().toISOString(),
          },
        ],
        { onConflict: 'meeting_id' },
      );
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      await admin.from('meeting_interpretation_channels').upsert(
        [
          {
            meeting_id: meetingId,
            interpreter_key: interpreterKey,
            interpreter_name: name,
            interpreter_lang: lang,
            active: true,
            updated_at: new Date().toISOString(),
          },
        ],
        { onConflict: 'meeting_id,interpreter_lang' },
      );
      return jsonWithSecurity({ ok: true, active: true, interpreterKey, interpreterName: name, interpreterLang: lang });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown interpretation action.', 400);
  } catch (err) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    }
    return internalError('Interpretation API', err);
  }
}
