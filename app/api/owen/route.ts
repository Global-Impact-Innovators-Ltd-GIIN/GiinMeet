// Owen in GiinMeet, Batch0 integration route. Flag OFF first.
//
// Identity law (Rocky PASS 8449 conditions): viewer, actor and admin
// identity come only from the authenticated session and the database.
// Nothing in the request body can claim a user id, a role or admin.
// The session token travels in the Authorization header (PR7 rules),
// never in the web address.
//
// Flag law: Owen is off unless a giinmeet_owen_settings row for the
// meeting host workspace exists with owen_enabled true and the kill
// switch false. A missing table, missing row or any lookup error
// means OFF. Flag off creates nothing and starts nothing, but safety
// actions (host delete, end, sensitive, host or authorised admin
// kill) stay reachable so a live session can always be shut down
// (Rocky FLAG 8817).
//
// Write law (Rocky FLAG 8817): read actions (status, ask, summary,
// drafts) never write session state. Writes are conditional on the
// row version read at request start, so a stale poll or ingest can
// never resurrect a deleted, sensitive or killed session. Refusal
// audit entries persist to the append only audit table.
//
// Every transition goes through the OwenSession state machine in
// src/owen/owen-core.mjs (exact attachment 711 core). Status is never
// updated directly in the database; the serialised session state is
// stored after the core accepts the transition.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';
import { isHost, isHostOrAdmitted } from '../_lib/meetingAccess';
// @ts-ignore plain module shipped exact from attachment 711
import { OwenSession } from '../../../src/owen/owen-core.mjs';
// @ts-ignore plain module, tested in owen-route.integration.test.mjs
import { isReadAction, isSafetyAction, saveSessionState, appendAuditEntries } from '../../../src/owen/owen-store.mjs';

async function flagState(admin: any, workspaceId: string) {
  try {
    const { data, error } = await admin
      .from('giinmeet_owen_settings')
      .select('owen_enabled, kill_switch, retention_days, is_giin_internal')
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (error || !data) return { enabled: false, kill: false, retentionDays: 30, isGiin: false };
    return {
      enabled: data.owen_enabled === true && data.kill_switch !== true,
      kill: data.kill_switch === true,
      retentionDays: data.retention_days || 30,
      isGiin: data.is_giin_internal === true,
    };
  } catch {
    return { enabled: false, kill: false, retentionDays: 30, isGiin: false };
  }
}

// Admin identity from the database profile of the authenticated user
// only. A caller can never add themselves or anyone else.
async function sessionAdminIds(admin: any, userId: string): Promise<string[]> {
  try {
    const { data } = await admin
      .from('profiles')
      .select('is_superadmin, is_suspended')
      .eq('id', userId)
      .maybeSingle();
    if (data?.is_superadmin === true && data?.is_suspended !== true) return [userId];
  } catch { /* fail closed: no admin */ }
  return [];
}

function serialise(s: any) {
  return {
    ...s,
    invitees: [...s.invitees],
    adminIds: [...s.adminIds],
  };
}
function rehydrate(state: any, adminIds: string[]) {
  const s = new OwenSession({
    meetingId: state.meetingId,
    workspaceId: state.workspaceId,
    hostId: state.hostId,
    invitees: state.invitees || [],
    adminIds, // always re-derived from the current session, never stored trust
    roster: state.roster || [],
    isGiinWorkspace: state.isGiinWorkspace,
    flagEnabled: state.flagEnabled,
    killSwitch: state.killSwitch,
    retentionDays: state.retentionDays,
  });
  Object.assign(s, state, {
    invitees: new Set(state.invitees || []),
    adminIds: new Set(adminIds),
  });
  return s;
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'owen', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const meetingId = body.meetingId as string | undefined;
    const action = String(body.action || '');
    if (!isUuid(meetingId)) return errorWithSecurity('BAD_REQUEST', 'A valid meeting is required.', 400);

    const admin = getAdminClient();
    if (!admin) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);

    // Identity: authenticated session only. Body userId, viewer, role
    // and admin fields are deliberately never read.
    const user = await getCaller(admin, bearerToken(req));
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to use Owen.', 401);
    const viewer = user.id;

    const { data: meeting } = await admin
      .from('meetings')
      .select('id, admin_id, user_id')
      .eq('id', meetingId)
      .maybeSingle();
    if (!meeting) return errorWithSecurity('NOT_FOUND', 'The meeting could not be found.', 404);
    const hostId = (meeting as any).admin_id || (meeting as any).user_id;
    const workspaceId = String(hostId);
    const flag = await flagState(admin, workspaceId);
    const host = await isHost(admin, meetingId, viewer);
    const adminIds = await sessionAdminIds(admin, viewer);
    const authorisedAdmin = adminIds.includes(viewer);
    // Flag off: nothing starts or changes, except safety shutdown.
    if (!flag.enabled && !isSafetyAction(action)) {
      return jsonWithSecurity({ ok: true, owen: 'off', announcement: 'Owen is off. Nothing is recorded.' });
    }
    const admitted = host || (await isHostOrAdmitted(admin, meetingId, viewer));
    // An authorised admin who is not a participant can still kill.
    if (!admitted && !(action === 'kill' && authorisedAdmin)) {
      return errorWithSecurity('FORBIDDEN', 'Only the host and invited people can use Owen for this meeting.', 403);
    }
    const role = host ? 'host' : 'invitee';

    const { data: row } = await admin
      .from('giinmeet_owen_sessions')
      .select('id, state, version')
      .eq('meeting_id', meetingId)
      .maybeSingle();

    // Admitted people are refreshed from the database on every call,
    // so late joiners are told and can view, and removed people lose
    // access at once. The body never supplies the invitee list.
    const { data: parts } = await admin
      .from('meeting_participants')
      .select('user_id, name')
      .eq('meeting_id', meetingId)
      .eq('status', 'Admitted');
    const invitees = (parts || []).map((p: any) => p.user_id).filter(Boolean);
    const roster = (parts || []).map((p: any) => p.name).filter(Boolean);

    let session: any;
    if (row?.state) {
      session = rehydrate(row.state, adminIds);
      session.flagEnabled = flag.enabled;
      // A kill already accepted by the core stays killed; the
      // settings kill switch can only add to it, never clear it.
      session.killSwitch = flag.kill || session.killSwitch === true;
      session.invitees = new Set(invitees);
      session.roster = roster;
    } else {
      // A status check creates nothing. Only the host starting Owen
      // creates state, and only while the flag is on.
      if (action === 'status') {
        return jsonWithSecurity({ ok: true, owen: 'ready', status: 'off', announcement: 'Owen is off. Nothing is recorded.' });
      }
      if (isSafetyAction(action) && action !== 'sensitive') {
        return jsonWithSecurity({ ok: true, owen: 'off', status: 'off', announcement: 'Owen is off. Nothing is recorded.' });
      }
      if (!host) return errorWithSecurity('FORBIDDEN', 'Only the host can turn Owen on.', 403);
      if (action !== 'start' && action !== 'sensitive') {
        return errorWithSecurity('OWEN_REFUSED', 'Owen is off for this meeting.', 409);
      }
      session = new OwenSession({
        meetingId,
        workspaceId,
        hostId,
        invitees,
        adminIds,
        roster,
        isGiinWorkspace: flag.isGiin,
        flagEnabled: flag.enabled,
        killSwitch: flag.kill,
        retentionDays: flag.retentionDays,
      });
    }

    let result: any = null;
    const auditBefore = session.audit.length;
    try {
      switch (action) {
        case 'start': result = session.start(viewer); break;
        case 'pause': result = session.pause(viewer); break;
        case 'resume': result = session.resume(viewer); break;
        case 'sensitive': result = session.sensitiveMode(viewer); break;
        case 'recording': result = session.setRecording(viewer, body.on === true); break;
        case 'kill': result = session.kill(viewer); break;
        case 'end': result = session.end(viewer, Number(body.minutesNoted) || 0); break;
        case 'delete': result = session.deleteAll(viewer); break;
        case 'ingest':
        case 'ingestBatch': {
          // Transcript feed: host session only, caption lines are
          // data, capped, and the core refuses unless Owen is live.
          if (!host) return errorWithSecurity('FORBIDDEN', 'Only the host can feed Owen notes.', 403);
          const lines = action === 'ingestBatch' && Array.isArray(body.lines)
            ? body.lines.slice(0, 50)
            : [{ speaker: body.speaker, time: body.time, text: body.text }];
          result = lines.map((l: any) => session.ingest({
            meetingId,
            speaker: String(l?.speaker || '').slice(0, 120),
            time: String(l?.time || '').slice(0, 32),
            text: String(l?.text || '').slice(0, 2000),
          }));
          break;
        }
        case 'sources':
          session.setSources(viewer, { screen: body.screen, meetingChat: body.meetingChat });
          result = { readScreen: session.readScreen, readMeetingChat: session.readMeetingChat };
          break;
        case 'support':
          session.grantSupportAccess(viewer, Math.min(Math.max(Number(body.hours) || 1, 1), 24));
          result = { supportAccess: 'granted, time boxed and audited' };
          break;
        case 'ask': result = session.ask(String(body.question || '').slice(0, 1000), viewer, role); break;
        case 'summary': result = session.summaryDraft(viewer, role); break;
        case 'emailDraft': result = session.emailDraft(viewer, role); break;
        case 'formDraft': result = session.formDraft(String(body.kind || 'feedback'), viewer, role); break;
        case 'approve': result = session.approve(viewer, String(body.what || '')); break;
        case 'status': result = { status: session.status, announcement: session.announcement() }; break;
        default: return errorWithSecurity('BAD_REQUEST', 'Unknown Owen action.', 400);
      }
    } catch (e: any) {
      // Refusals are audited by the core; persist those entries to the
      // append only audit table without writing session state, so a
      // refusal can never resurrect or mutate the stored session.
      await appendAuditEntries(admin, row?.id ?? null, session.audit.slice(auditBefore));
      return errorWithSecurity('OWEN_REFUSED', String(e?.message || 'Owen refused that.'), 409);
    }

    // Read actions never write. A poll that read live state before a
    // host delete, sensitive or kill therefore writes nothing back.
    if (!isReadAction(action)) {
      const saved = await saveSessionState(admin, {
        row: row?.state ? row : null,
        meetingId, workspaceId, hostId, session, state: serialise(session),
      });
      if (saved.conflict) {
        return errorWithSecurity('OWEN_CONFLICT', 'Owen changed in another request. Nothing was overwritten.', 409);
      }
      if (saved.error) return internalError('Owen API save', saved.error);
      await appendAuditEntries(admin, saved.id ?? row?.id ?? null, session.audit.slice(auditBefore));
    }

    return jsonWithSecurity({
      ok: true,
      status: session.status,
      announcement: session.announcement(),
      result,
    });
  } catch (err) {
    return internalError('Owen API', err);
  }
}
