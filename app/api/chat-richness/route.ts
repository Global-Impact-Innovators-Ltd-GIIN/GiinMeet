// Parity Wave H, chat richness API.
// GET  (Authorization: Bearer) lists the caller's flags, edit history, tasks
// and scheduled messages.
// POST { accessToken, action, ... } records one richness change:
// flag (pin, star or hide, on or off), edit (with history), schedule
// (create, cancel, mark sent), view-once (mark viewed), task (create,
// toggle done, delete).
// Server only (service-role key). Needs giinmeet_parity_chat_richness.sql:
// without the tables the route answers NOT_CONFIGURED instead of
// pretending the change was saved. Chat messages themselves stay in
// the existing messages table; this route never stores a message.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const TAG = 'ChatRichness';
const NOT_CONFIGURED = 'Chat richness needs the database setup first (run giinmeet_parity_chat_richness.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const toFlag = (row: any): any => ({
  id: row.id,
  threadId: row.thread_id || '',
  messageId: row.message_id || '',
  kind: row.kind || '',
  snapshotText: row.snapshot_text || '',
  snapshotSender: row.snapshot_sender || '',
  threadName: row.thread_name || '',
  createdAt: row.created_at || '',
  serverSaved: true,
});

const toEdit = (row: any): any => ({
  id: row.id,
  threadId: row.thread_id || '',
  messageId: row.message_id || '',
  previousText: row.previous_text || '',
  newText: row.new_text || '',
  createdAt: row.created_at || '',
  serverSaved: true,
});

const toTask = (row: any): any => ({
  id: row.id,
  threadId: row.thread_id || '',
  threadName: row.thread_name || '',
  sourceMessageId: row.source_message_id || '',
  sourceText: row.source_text || '',
  sourceSender: row.source_sender || '',
  title: row.title || '',
  assigneeId: row.assignee_id || '',
  assigneeName: row.assignee_name || '',
  dueAt: row.due_at || '',
  status: row.status || 'open',
  createdAt: row.created_at || '',
  serverSaved: true,
});

const toScheduled = (row: any): any => ({
  id: row.id,
  threadId: row.thread_id || '',
  threadName: row.thread_name || '',
  text: row.text || '',
  sendAt: row.send_at || '',
  status: row.status || 'pending',
  createdAt: row.created_at || '',
  serverSaved: true,
});

async function requireCaller(req: NextRequest, body: Record<string, unknown>) {
  const admin = getAdminClient();
  if (!admin) return { admin: null, user: null, misconfigured: true };
  const token = (body.accessToken as string) || bearerToken(req) || undefined;
  const user = await getCaller(admin, token);
  return { admin, user, misconfigured: false };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'chat-richness-list', 60, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, {});
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open your chat richness.', 401);
    const [flags, edits, tasks, scheduled] = await Promise.all([
      admin.from('chat_message_flags').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(500),
      admin.from('chat_message_edits').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(500),
      admin.from('chat_message_tasks').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(200),
      admin.from('chat_scheduled_messages').select('*').eq('user_id', user.id).order('send_at', { ascending: true }).limit(200),
    ]);
    const firstError = flags.error || edits.error || tasks.error || scheduled.error;
    if (firstError) {
      if (isMissingTable(firstError)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, firstError);
    }
    return jsonWithSecurity({
      ok: true,
      flags: (flags.data || []).map(toFlag),
      edits: (edits.data || []).map(toEdit),
      tasks: (tasks.data || []).map(toTask),
      scheduled: (scheduled.data || []).map(toScheduled),
    });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'chat-richness-write', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const { admin, user, misconfigured } = await requireCaller(req, body);
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to use chat richness.', 401);
    const action = String(body.action || '');
    const threadId = cleanText(body.threadId, 300);
    const messageId = cleanText(body.messageId, 300);

    if (action === 'flag') {
      const kind = String(body.kind || '');
      if (!['pin', 'star', 'hide'].includes(kind)) return errorWithSecurity('BAD_REQUEST', 'That flag is not known.', 400);
      if (!messageId) return errorWithSecurity('BAD_REQUEST', 'A message id is needed.', 400);
      if (body.value === false) {
        const { error } = await admin.from('chat_message_flags').delete().eq('user_id', user.id).eq('message_id', messageId).eq('kind', kind);
        if (error) {
          if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
          return internalError(TAG, error);
        }
        return jsonWithSecurity({ ok: true, removed: true });
      }
      const row: Record<string, unknown> = {
        user_id: user.id,
        thread_id: threadId,
        message_id: messageId,
        kind,
        snapshot_text: cleanText(body.snapshotText, 2000),
        snapshot_sender: cleanText(body.snapshotSender, 200),
        thread_name: cleanText(body.threadName, 200),
      };
      const { data, error } = await admin.from('chat_message_flags').upsert([row], { onConflict: 'user_id,message_id,kind' }).select('*').maybeSingle();
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, flag: data ? toFlag(data) : null }, 201);
    }

    if (action === 'edit') {
      if (!messageId) return errorWithSecurity('BAD_REQUEST', 'A message id is needed.', 400);
      const newText = cleanText(body.newText, 5000);
      if (!newText) return errorWithSecurity('BAD_REQUEST', 'The edited message is empty.', 400);
      const row: Record<string, unknown> = {
        user_id: user.id,
        thread_id: threadId,
        message_id: messageId,
        previous_text: cleanText(body.previousText, 5000),
        new_text: newText,
      };
      const { data, error } = await admin.from('chat_message_edits').insert([row]).select('*').maybeSingle();
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, edit: data ? toEdit(data) : null }, 201);
    }

    if (action === 'schedule') {
      const scheduled = body.scheduled as Record<string, unknown> | undefined;
      const text = cleanText(scheduled?.text, 5000);
      const sendAt = typeof scheduled?.sendAt === 'string' ? scheduled.sendAt : '';
      if (!text || !sendAt || Number.isNaN(Date.parse(sendAt))) return errorWithSecurity('BAD_REQUEST', 'A scheduled message needs text and a send time.', 400);
      const row: Record<string, unknown> = {
        user_id: user.id,
        thread_id: cleanText(scheduled?.threadId, 300),
        thread_name: cleanText(scheduled?.threadName, 200),
        text,
        send_at: sendAt,
        status: 'pending',
      };
      if (typeof scheduled?.id === 'string' && /^[0-9a-f-]{36}$/i.test(scheduled.id)) row.id = scheduled.id;
      const { data, error } = await admin.from('chat_scheduled_messages').insert([row]).select('*').maybeSingle();
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, scheduled: data ? toScheduled(data) : null }, 201);
    }

    if (action === 'schedule-cancel' || action === 'schedule-sent') {
      const id = cleanText(body.scheduledId, 100);
      if (!id) return errorWithSecurity('BAD_REQUEST', 'A scheduled message id is needed.', 400);
      const status = action === 'schedule-cancel' ? 'cancelled' : 'sent';
      const patch: Record<string, unknown> = { status };
      if (status === 'sent') patch.sent_at = new Date().toISOString();
      const { error } = await admin.from('chat_scheduled_messages').update(patch).eq('id', id).eq('user_id', user.id);
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, updated: true });
    }

    if (action === 'view-once') {
      if (!messageId) return errorWithSecurity('BAD_REQUEST', 'A message id is needed.', 400);
      const { error } = await admin.from('chat_view_once').upsert(
        [{ user_id: user.id, thread_id: threadId, message_id: messageId }],
        { onConflict: 'user_id,message_id' },
      );
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, viewed: true });
    }

    if (action === 'task') {
      const task = body.task as Record<string, unknown> | undefined;
      const title = cleanText(task?.title, 500);
      if (!title) return errorWithSecurity('BAD_REQUEST', 'A task needs a title.', 400);
      const row: Record<string, unknown> = {
        user_id: user.id,
        thread_id: cleanText(task?.threadId, 300),
        thread_name: cleanText(task?.threadName, 200),
        source_message_id: cleanText(task?.sourceMessageId, 300),
        source_text: cleanText(task?.sourceText, 2000),
        source_sender: cleanText(task?.sourceSender, 200),
        title,
        assignee_id: cleanText(task?.assigneeId, 300),
        assignee_name: cleanText(task?.assigneeName, 200),
        due_at: typeof task?.dueAt === 'string' && task.dueAt ? task.dueAt : null,
        status: 'open',
      };
      if (typeof task?.id === 'string' && /^[0-9a-f-]{36}$/i.test(task.id)) row.id = task.id;
      const { data, error } = await admin.from('chat_message_tasks').insert([row]).select('*').maybeSingle();
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, task: data ? toTask(data) : null }, 201);
    }

    if (action === 'task-toggle') {
      const id = cleanText(body.taskId, 100);
      if (!id) return errorWithSecurity('BAD_REQUEST', 'A task id is needed.', 400);
      const done = body.done === true;
      const patch: Record<string, unknown> = { status: done ? 'done' : 'open', done_at: done ? new Date().toISOString() : null };
      const { error } = await admin.from('chat_message_tasks').update(patch).eq('id', id).eq('user_id', user.id);
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, updated: true });
    }

    if (action === 'task-delete') {
      const id = cleanText(body.taskId, 100);
      if (!id) return errorWithSecurity('BAD_REQUEST', 'A task id is needed.', 400);
      const { error } = await admin.from('chat_message_tasks').delete().eq('id', id).eq('user_id', user.id);
      if (error) {
        if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, deleted: true });
    }

    return errorWithSecurity('BAD_REQUEST', 'That chat richness action is not known.', 400);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
