// Parity Wave D, New 32: lesson library API.
// GET  (Authorization: Bearer) lists the caller's own lessons.
// POST { accessToken, lesson } creates one.
// Server only (service-role key). Needs giinmeet_parity_learning.sql:
// without the lessons table the route answers NOT_CONFIGURED instead
// of pretending the lesson was saved.
import { NextRequest } from 'next/server';
import {
  checkRateLimit, cleanText, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody,
} from '../_lib/security';
import { bearerToken } from '../_lib/bearer';

const TAG = 'Lessons';
const NOT_CONFIGURED = 'Lessons need the database setup first (run giinmeet_parity_learning.sql).';

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const toLesson = (row: any): any => ({
  id: row.id,
  title: row.title || '',
  description: row.description || '',
  className: row.class_name || '',
  subject: row.subject || '',
  kind: row.kind || 'slides',
  videoUrl: row.video_url || '',
  videoMinutes: row.video_minutes || 0,
  slides: Array.isArray(row.slides) ? row.slides : [],
  notes: row.notes || '',
  files: Array.isArray(row.files) ? row.files : [],
  release: row.release || 'now',
  releaseAt: row.release_at || '',
  prerequisiteId: row.prerequisite_id || '',
  completionRule: row.completion_rule || 'open-all',
  quiz: Array.isArray(row.quiz) ? row.quiz : [],
  passMark: row.pass_mark || 60,
  captionsLanguage: row.captions_language || 'auto',
  allowDownloads: row.allow_downloads !== false,
  certificateOnComplete: !!row.certificate_on_complete,
  allowQuestions: row.allow_questions !== false,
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
    const limited = checkRateLimit(req, 'lessons-list', 60, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, {});
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to open the lesson library.', 401);
    const { data, error } = await admin.from('lessons').select('*').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(200);
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, lessons: (data || []).map(toLesson) });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'lessons-create', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const { admin, user, misconfigured } = await requireCaller(req, body);
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to publish a lesson.', 401);
    const lesson = body.lesson as Record<string, unknown> | undefined;
    const title = cleanText(lesson?.title, 200);
    if (!title) return errorWithSecurity('BAD_REQUEST', 'A lesson needs a title.', 400);
    const row: Record<string, unknown> = {
      owner_id: user.id,
      title,
      description: cleanText(lesson?.description, 2000),
      class_name: cleanText(lesson?.className, 200),
      subject: cleanText(lesson?.subject, 200),
      kind: ['slides', 'video', 'mixed'].includes(String(lesson?.kind)) ? String(lesson?.kind) : 'slides',
      video_url: cleanText(lesson?.videoUrl, 500),
      video_minutes: Math.max(0, Math.min(600, parseInt(String(lesson?.videoMinutes || 0), 10) || 0)),
      slides: Array.isArray(lesson?.slides) ? (lesson?.slides as unknown[]).slice(0, 100) : [],
      notes: cleanText(lesson?.notes, 5000),
      files: Array.isArray(lesson?.files) ? (lesson?.files as unknown[]).slice(0, 50) : [],
      release: lesson?.release === 'scheduled' ? 'scheduled' : 'now',
      release_at: typeof lesson?.releaseAt === 'string' && lesson.releaseAt ? lesson.releaseAt : null,
      prerequisite_id: typeof lesson?.prerequisiteId === 'string' && lesson.prerequisiteId ? lesson.prerequisiteId : null,
      completion_rule: ['open-all', 'watch-video', 'pass-quiz'].includes(String(lesson?.completionRule)) ? String(lesson?.completionRule) : 'open-all',
      quiz: Array.isArray(lesson?.quiz) ? (lesson?.quiz as unknown[]).slice(0, 50) : [],
      pass_mark: Math.max(0, Math.min(100, parseInt(String(lesson?.passMark || 60), 10) || 60)),
      captions_language: ['en', 'fr', 'rw', 'auto'].includes(String(lesson?.captionsLanguage)) ? String(lesson?.captionsLanguage) : 'auto',
      allow_downloads: lesson?.allowDownloads !== false,
      certificate_on_complete: !!lesson?.certificateOnComplete,
      allow_questions: lesson?.allowQuestions !== false,
    };
    if (typeof lesson?.id === 'string' && /^[0-9a-f-]{36}$/i.test(lesson.id)) row.id = lesson.id;
    const { data, error } = await admin.from('lessons').insert([row]).select('*').maybeSingle();
    if (error) {
      if (isMissingTable(error)) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);
      return internalError(TAG, error);
    }
    return jsonWithSecurity({ ok: true, lesson: toLesson(data) }, 201);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
