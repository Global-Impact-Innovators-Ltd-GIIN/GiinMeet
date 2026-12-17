// Parity Wave I: per-thread chat settings (mute a thread, mentions only).
// GET  (Authorization: Bearer) lists the caller's own thread settings.
// POST { accessToken, threadId, notifyMode } saves one thread's setting.
// Server only (service-role key). Needs giinmeet_parity_group_settings.sql:
// without the chat_thread_settings table the route answers NOT_CONFIGURED
// instead of pretending the setting was saved.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const TAG = 'ChatSettings';
const NOT_CONFIGURED = 'Chat settings need the database setup first (run giinmeet_parity_group_settings.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const MODES = ['all', 'mentions', 'muted'];

async function requireCaller(req: NextRequest, body: Record<string, unknown>) {
  const admin = getAdminClient();
  if (!admin) return { admin: null, user: null, misconfigured: true };
  const token = (body.accessToken as string) || bearerToken(req) || undefined;
  const user = await getCaller(admin, token);
  return { admin, user, misconfigured: false };
}

const toSetting = (row: any): any => ({
  threadId: row.thread_id || '',
  notifyMode: row.notify_mode || 'all',
  updatedAt: row.updated_at || '',
  serverSaved: true,
});

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'chat-settings-list', 60, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, {});
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open chat settings.', 401);
    const { data, error } = await admin.from('chat_thread_settings').select('*').eq('user_id', user.id).limit(500);
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, settings: (data || []).map(toSetting) });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'chat-settings-save', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const { admin, user, misconfigured } = await requireCaller(req, body);
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to change chat settings.', 401);
    const threadId = cleanText(body.threadId, 200);
    if (!threadId) return errorWithSecurity('BAD_REQUEST', 'A chat is needed to save its settings.', 400);
    const notifyMode = MODES.includes(String(body.notifyMode)) ? String(body.notifyMode) : '';
    if (!notifyMode) return errorWithSecurity('BAD_REQUEST', 'Pick how this chat should notify you.', 400);
    const { data, error } = await admin
      .from('chat_thread_settings')
      .upsert(
        { user_id: user.id, thread_id: threadId, notify_mode: notifyMode, updated_at: new Date().toISOString() },
        { onConflict: 'user_id,thread_id' },
      )
      .select('*')
      .maybeSingle();
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, setting: toSetting(data) });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
