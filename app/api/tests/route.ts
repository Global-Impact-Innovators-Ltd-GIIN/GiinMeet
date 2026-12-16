// GiinMeet Online Tests — server API (parity build, Wave A).
//
// POST { action, ... } — one route, action dispatch, same pattern as
// POST /api/interviews and POST /api/meetings/paid.
//
// Host actions (signed-in, accessToken required, 401 without it):
//   list             { accessToken } — the host's tests.
//   create           { accessToken, test, questions? } — stores the
//                      test and its bank questions on the server.
//   get              { accessToken, testId } — test plus attempts,
//                      invitations and messages.
//   dashboard        { accessToken, testId } — counts and averages.
//   grade            { accessToken, attemptId, manualScore, totalScore,
//                      passed } — saves a manual grade.
//   extend           { accessToken, attemptId, minutes } — extra time
//                      for one student while running.
//   message          { accessToken, attemptId, text } — private message
//                      to a student during the test.
//   reopen           { accessToken, attemptId } — reopen after a problem.
//   invite-bulk      { accessToken, testId, people: [{name,email,token}] }
//                      — stores invitations and emails each person
//                      their own link, the passcode and the link
//                      expiry date. An email only counts as sent when
//                      Resend accepts it.
//   email-certificate { accessToken, certificate } — emails a passed
//                      candidate their certificate.
//   export           { accessToken, testId } — result rows for CSV/PDF.
//   attempt-update   { accessToken, attempt } — host sync of an attempt.
//
// Candidate actions (invitation token IS the credential):
//   verify-token     { token } — public test info, never answers.
//   attempt-start    { token, attempt } — stores a started attempt.
//   attempt-submit   { token, attempt } — stores the submitted
//                      attempt, auto-grades on the server, and issues
//                      a certificate row when the candidate passed.
//   result           { token, attemptId } — score when released.
//
// Every test table has RLS enabled with NO public policy: only this
// service-role client reads or writes them. Until
// giinmeet_parity_tests.sql has been run, every action answers
// NOT_CONFIGURED and the client keeps its local copy as the truth.
// Paid tests are reservations only: no provider is connected, so
// nothing is ever charged here; the host grants access by hand.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isEmail,
  jsonWithSecurity,
  readJsonBody,
} from '../_lib/security';
import { sendMail, mailerConfigured } from '../../../src/utils/mailer';
import { brandedEmailHtml, emailButton, emailLinkFallback, escapeHtml } from '../../../src/utils/emailTemplate';

const TAG = 'tests';
const TABLE_MISSING =
  'Online tests need the database setup first (run giinmeet_parity_tests.sql in Supabase).';

function isMissingTable(err: any): boolean {
  const msg = String(err?.message || '');
  return err?.code === '42P01' || msg.includes('does not exist') || msg.includes('relation');
}

function notConfigured() {
  return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: TABLE_MISSING });
}

function asText(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

// Server-side auto-grade, same rules as the client (src/utils/tests.ts).
// Short answers, essays, code without keywords and file uploads are
// never auto-graded here either; they go to the manual marking screen.
function serverAutoGrade(paper: any[], answers: Record<string, unknown>): { autoScore: number; needsManual: number; possible: number } {
  let autoScore = 0;
  let needsManual = 0;
  let possible = 0;
  for (const q of paper || []) {
    const marks = Number(q?.marks) || 0;
    possible += marks;
    const a = answers?.[q?.id];
    if (q?.type === 'mcq') {
      if (Number(a) === q.correctIndex) autoScore += marks;
    } else if (q?.type === 'true_false') {
      if (Boolean(a) === Boolean(q.correctBoolean)) autoScore += marks;
    } else if (q?.type === 'matching' && q.pairs) {
      const per = marks / Math.max(1, q.pairs.length);
      let earned = 0;
      q.pairs.forEach((p: any, i: number) => {
        const given = (a as Record<string, string>) || {};
        const val = String(given[String(i)] ?? given[p.left] ?? '').trim().toLowerCase();
        if (val === String(p.right || '').trim().toLowerCase()) earned += per;
      });
      autoScore += Math.round(earned * 100) / 100;
    } else if (q?.type === 'fill_blank' && q.blanks) {
      const accepted = (q.blanks as string[]).map((b: string) => b.split('|').map((s: string) => s.trim().toLowerCase()));
      const given = Array.isArray(a) ? (a as unknown[]).map((x) => String(x ?? '').trim().toLowerCase()) : [String(a ?? '').trim().toLowerCase()];
      const per = marks / Math.max(1, accepted.length);
      let earned = 0;
      accepted.forEach((alts: string[], i: number) => {
        if (alts.includes(given[i] || '')) earned += per;
      });
      autoScore += Math.round(earned * 100) / 100;
    } else {
      needsManual += 1;
    }
  }
  return { autoScore, needsManual, possible };
}

async function loadInvitation(admin: any, token: string) {
  const { data, error } = await admin
    .from('giinmeet_test_invitations')
    .select('*')
    .eq('token', token)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

async function loadTest(admin: any, testId: string) {
  const { data, error } = await admin
    .from('giinmeet_tests')
    .select('*')
    .eq('id', testId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function GET() {
  return errorWithSecurity('UNAUTHORISED', 'Sign in to use online tests.', 401);
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'tests', 30, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req, 256 * 1024);
    const action = asText(body.action);
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken : undefined;
    const token = typeof body.token === 'string' ? body.token : '';

    const HOST_ACTIONS = new Set([
      'list', 'create', 'get', 'dashboard', 'grade', 'extend', 'message',
      'reopen', 'invite-bulk', 'email-certificate', 'export', 'attempt-update',
    ]);
    const PUBLIC_ACTIONS = new Set(['verify-token', 'attempt-start', 'attempt-submit', 'result']);
    if (!HOST_ACTIONS.has(action) && !PUBLIC_ACTIONS.has(action)) {
      return errorWithSecurity('BAD_REQUEST', 'Unknown test action.', 400);
    }
    if (HOST_ACTIONS.has(action) && !accessToken) {
      return errorWithSecurity('UNAUTHORISED', 'Sign in to manage online tests.', 401);
    }
    if (PUBLIC_ACTIONS.has(action) && !token) {
      return errorWithSecurity('UNAUTHORISED', 'A valid test link is required.', 401);
    }

    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }

    // ---- verify-token: public test info, never answers. ----
    if (action === 'verify-token') {
      const inv = await loadInvitation(admin, token);
      if (!inv) return errorWithSecurity('NOT_FOUND', 'That test link is not valid.', 404);
      const testRow = await loadTest(admin, inv.test_id);
      if (!testRow) return jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: TABLE_MISSING });
      const test = testRow.data || {};
      return jsonWithSecurity({
        ok: true, name: inv.data?.name || '', email: inv.data?.email || '',
        test: {
          id: testRow.id, title: test.title, subject: test.subject,
          description: test.description, instructions: test.instructions,
          timeLimitMinutes: test.timeLimitMinutes, passMark: test.passMark,
          feeCents: test.feeCents, currency: test.currency,
          linkExpiry: inv.data?.linkExpiry || test.linkExpiry,
        },
      });
    }

    // ---- host caller for everything below. ----
    let caller: any = null;
    if (HOST_ACTIONS.has(action)) {
      caller = await getCaller(admin, accessToken);
      if (!caller) return errorWithSecurity('UNAUTHORISED', 'Sign in to manage online tests.', 401);
    }

    // ---- list ----
    if (action === 'list') {
      const { data, error } = await admin
        .from('giinmeet_tests')
        .select('*')
        .eq('host_id', caller.id)
        .order('created_at', { ascending: false });
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, tests: (data || []).map((r: any) => r.data || {}) });
    }

    // ---- create ----
    if (action === 'create') {
      const test = (body.test || {}) as Record<string, unknown>;
      const testId = asText(test.id);
      if (!testId || !asText(test.title)) {
        return errorWithSecurity('BAD_REQUEST', 'A test needs a title.', 400);
      }
      const { error } = await admin.from('giinmeet_tests').upsert({
        id: testId, host_id: caller.id, status: asText(test.status) || 'draft', data: test,
      });
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      const questions = Array.isArray(body.questions) ? body.questions : [];
      for (const q of questions) {
        const qid = asText((q as any)?.id);
        if (!qid) continue;
        await admin.from('giinmeet_test_questions').upsert({
          id: qid, test_id: testId, data: q,
        });
      }
      return jsonWithSecurity({ ok: true, testId });
    }

    // ---- get / dashboard / export ----
    if (action === 'get' || action === 'dashboard' || action === 'export') {
      const testId = asText(body.testId);
      const testRow = await loadTest(admin, testId);
      if (!testRow) {
        const { error } = await admin.from('giinmeet_tests').select('id').limit(1);
        if (error && isMissingTable(error)) return notConfigured();
        return errorWithSecurity('NOT_FOUND', 'That test was not found.', 404);
      }
      if (testRow.host_id !== caller.id) {
        return errorWithSecurity('UNAUTHORISED', 'Only the test host can see this.', 401);
      }
      const { data: attempts, error: attErr } = await admin
        .from('giinmeet_test_attempts').select('*').eq('test_id', testId);
      if (attErr && isMissingTable(attErr)) return notConfigured();
      const { data: invs } = await admin
        .from('giinmeet_test_invitations').select('*').eq('test_id', testId);
      const { data: msgs } = await admin
        .from('giinmeet_test_messages').select('*').eq('test_id', testId);
      const attRows = (attempts || []).map((r: any) => r.data || {});
      if (action === 'get') {
        return jsonWithSecurity({
          ok: true, test: testRow.data || {}, attempts: attRows,
          invitations: (invs || []).map((r: any) => r.data || {}),
          messages: (msgs || []).map((r: any) => r.data || {}),
        });
      }
      if (action === 'dashboard') {
        const finished = attRows.filter((a: any) => a.status !== 'in_progress');
        const graded = finished.filter((a: any) => a.totalScore !== null && a.totalScore !== undefined);
        const avg = graded.length > 0
          ? Math.round(graded.reduce((s: number, a: any) => s + (Number(a.totalScore || 0) / Math.max(1, Number(a.possible || 0))) * 100, 0) / graded.length)
          : 0;
        return jsonWithSecurity({
          ok: true,
          invited: (invs || []).length, started: attRows.length,
          writing: attRows.filter((a: any) => a.status === 'in_progress').length,
          finished: finished.length, averageScore: avg,
          flags: attRows.reduce((s: number, a: any) => s + ((a.flags || []).length), 0),
        });
      }
      const rows = attRows.filter((a: any) => a.status !== 'in_progress').map((a: any) => ({
        candidate: a.candidateName || '', email: a.candidateEmail || '', paper_id: a.paperId || '',
        score: a.totalScore ?? '', passed: a.passed === null || a.passed === undefined ? '' : a.passed ? 'Pass' : 'Fail',
        flags: (a.flags || []).length, time_away_seconds: a.timeAwaySeconds || 0,
        submitted: a.submittedAt || '',
      }));
      return jsonWithSecurity({ ok: true, rows });
    }

    // ---- grade / extend / reopen / attempt-update ----
    if (action === 'grade' || action === 'extend' || action === 'reopen' || action === 'attempt-update') {
      const attempt = (body.attempt || {}) as Record<string, unknown>;
      const attemptId = asText(body.attemptId) || asText(attempt.id);
      if (!attemptId) return errorWithSecurity('BAD_REQUEST', 'An attempt is required.', 400);
      const { data: row, error: loadErr } = await admin
        .from('giinmeet_test_attempts').select('*').eq('id', attemptId).maybeSingle();
      if (loadErr && isMissingTable(loadErr)) return notConfigured();
      if (!row) return errorWithSecurity('NOT_FOUND', 'That attempt was not found.', 404);
      const testRow = await loadTest(admin, row.test_id);
      if (!testRow || testRow.host_id !== caller.id) {
        return errorWithSecurity('UNAUTHORISED', 'Only the test host can change this.', 401);
      }
      const next = { ...(row.data || {}) };
      if (action === 'grade') {
        next.manualScore = Number(body.manualScore) || 0;
        next.totalScore = Number(body.totalScore);
        next.passed = Boolean(body.passed);
        next.status = 'graded';
      } else if (action === 'extend') {
        const mins = Number(body.minutes) || 10;
        next.endsAt = new Date(new Date(next.endsAt || Date.now()).getTime() + mins * 60 * 1000).toISOString();
        next.extraTimeMinutes = (Number(next.extraTimeMinutes) || 0) + mins;
      } else if (action === 'reopen') {
        next.status = 'in_progress';
        next.submittedAt = null;
        next.totalScore = null;
        next.passed = null;
        next.endsAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      } else {
        Object.assign(next, attempt);
      }
      const { error } = await admin
        .from('giinmeet_test_attempts').update({ data: next, status: next.status || row.status }).eq('id', attemptId);
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, attempt: next });
    }

    // ---- message ----
    if (action === 'message') {
      const attemptId = asText(body.attemptId);
      const text = cleanText(body.text, 500);
      if (!attemptId || !text) return errorWithSecurity('BAD_REQUEST', 'A message needs text.', 400);
      const { data: row } = await admin
        .from('giinmeet_test_attempts').select('*').eq('id', attemptId).maybeSingle();
      if (!row) return errorWithSecurity('NOT_FOUND', 'That attempt was not found.', 404);
      const msg = {
        id: `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        testId: row.test_id, attemptId, fromHost: true, text, at: new Date().toISOString(),
      };
      const { error } = await admin.from('giinmeet_test_messages').insert({
        id: msg.id, test_id: row.test_id, attempt_id: attemptId, data: msg,
      });
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, message: msg });
    }

    // ---- invite-bulk ----
    if (action === 'invite-bulk') {
      const testId = asText(body.testId);
      const people = Array.isArray(body.people) ? body.people : [];
      const testRow = await loadTest(admin, testId);
      if (!testRow) {
        const { error } = await admin.from('giinmeet_tests').select('id').limit(1);
        if (error && isMissingTable(error)) return notConfigured();
        return errorWithSecurity('NOT_FOUND', 'That test was not found.', 404);
      }
      if (testRow.host_id !== caller.id) {
        return errorWithSecurity('UNAUTHORISED', 'Only the test host can invite people.', 401);
      }
      const test = testRow.data || {};
      const origin = (process.env.NEXT_PUBLIC_APP_URL || 'https://giinmeet.nimdaukus.com').replace(/\/+$/, '');
      const results: { email: string; sent: boolean; error?: string }[] = [];
      for (const p of people) {
        const person = p as Record<string, unknown>;
        const email = asText(person.email).toLowerCase();
        const name = asText(person.name);
        const pToken = asText(person.token);
        if (!isEmail(email) || !pToken) {
          results.push({ email, sent: false, error: 'A valid email is required.' });
          continue;
        }
        const inv = {
          id: `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          testId, name, email, token: pToken,
          linkExpiry: test.linkExpiry || '', sentAt: null, openedAt: null,
          startedAt: null, finishedAt: null, status: 'pending', mailError: '',
        };
        const { error: upErr } = await admin.from('giinmeet_test_invitations').upsert({
          id: inv.id, test_id: testId, token: pToken, data: inv,
        });
        if (upErr) {
          if (isMissingTable(upErr)) return notConfigured();
          results.push({ email, sent: false, error: 'Could not save the invitation.' });
          continue;
        }
        if (!mailerConfigured()) {
          results.push({ email, sent: false, error: 'Email is not configured yet. Copy the link instead.' });
          continue;
        }
        const link = `${origin}/#/test?token=${pToken}`;
        const esc = escapeHtml;
        const sent = await sendMail(
          email,
          `Your GIIN Meet test: ${test.title || 'Online test'}`,
          `Hello ${name},\n\nYou are invited to take "${test.title || 'an online test'}" on GIIN Meet.\n\nOpen your test:\n${link}\nPasscode: ${test.passcode || 'none'}\nLink expires: ${test.linkExpiry || 'not set'}\n\nYour paper is unique to you. Screenshots and screen recording are not allowed during the test, and leaving the test tab is recorded in your integrity report.\n\nGIIN Meet, Global Impact Innovators Ltd\n${origin}`,
          brandedEmailHtml({
            subject: `Your GIIN Meet test: ${test.title || 'Online test'}`,
            preheader: `You are invited to take ${test.title || 'an online test'} on GIIN Meet.`,
            heading: test.title || 'Online test',
            subheading: 'GIIN Meet test invitation',
            bodyHtml: `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hello ${esc(name)}, you are invited to take this test on GIIN Meet.</p>${emailButton('Open your test', link)}<p style="margin:0 0 12px;font-size:15px;line-height:1.65;"><strong>Passcode:</strong> ${esc(test.passcode || 'none')}<br><strong>Link expires:</strong> ${esc(test.linkExpiry || 'not set')}</p>${emailLinkFallback(link)}<p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">Your paper is unique to you. Screenshots and screen recording are not allowed during the test, and leaving the test tab is recorded in your integrity report.</p>`,
          }),
          { replyTo: caller.email || undefined },
        );
        if (sent.ok) {
          await admin.from('giinmeet_test_invitations').update({
            data: { ...inv, status: 'sent', sentAt: new Date().toISOString() },
          }).eq('token', pToken);
          results.push({ email, sent: true });
        } else {
          results.push({ email, sent: false, error: 'The email could not be sent. Copy the link instead.' });
        }
      }
      return jsonWithSecurity({ ok: true, results, emailConfigured: mailerConfigured() });
    }

    // ---- email-certificate ----
    if (action === 'email-certificate') {
      const cert = (body.certificate || {}) as Record<string, unknown>;
      const email = asText(cert.candidateEmail);
      if (!isEmail(email)) return errorWithSecurity('BAD_REQUEST', 'A valid email is required.', 400);
      if (!mailerConfigured()) {
        return jsonWithSecurity({ ok: false, emailed: false, message: 'Email is not configured yet. Download the certificate instead.' });
      }
      const sent = await sendMail(
        email,
        `Your GiinMeet certificate: ${cert.testTitle || 'Online test'}`,
        `Hello ${cert.candidateName || ''},\n\nYou passed "${cert.testTitle || 'an online test'}" on GiinMeet with ${cert.scorePercent || 0}%.\n\nYour certificate code is ${cert.code || ''}. Download your certificate from GiinMeet, in Tests, Certificates.\n\nGiinMeet`,
      );
      return jsonWithSecurity({ ok: sent.ok, emailed: sent.ok, message: sent.ok ? 'Certificate emailed.' : 'The email could not be sent.' });
    }

    // ---- candidate: attempt-start ----
    if (action === 'attempt-start') {
      const inv = await loadInvitation(admin, token);
      if (!inv) return errorWithSecurity('NOT_FOUND', 'That test link is not valid.', 404);
      const attempt = (body.attempt || {}) as Record<string, unknown>;
      const attemptId = asText(attempt.id);
      if (!attemptId) return errorWithSecurity('BAD_REQUEST', 'An attempt is required.', 400);
      const { error } = await admin.from('giinmeet_test_attempts').upsert({
        id: attemptId, test_id: inv.test_id,
        candidate_email: asText(attempt.candidateEmail).toLowerCase(),
        status: 'in_progress', data: attempt,
      });
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      await admin.from('giinmeet_test_invitations').update({
        data: { ...(inv.data || {}), status: 'started', startedAt: new Date().toISOString() },
      }).eq('token', token);
      return jsonWithSecurity({ ok: true });
    }

    // ---- candidate: attempt-submit (server auto-grade + certificate) ----
    if (action === 'attempt-submit') {
      const inv = await loadInvitation(admin, token);
      if (!inv) return errorWithSecurity('NOT_FOUND', 'That test link is not valid.', 404);
      const attempt = (body.attempt || {}) as Record<string, unknown>;
      const attemptId = asText(attempt.id);
      if (!attemptId) return errorWithSecurity('BAD_REQUEST', 'An attempt is required.', 400);
      const testRow = await loadTest(admin, inv.test_id);
      const test = testRow?.data || {};
      const g = serverAutoGrade((attempt.paper as any[]) || [], (attempt.answers as Record<string, unknown>) || {});
      const totalScore = g.needsManual > 0 ? null : g.autoScore;
      const passed = totalScore === null ? null : Math.round((totalScore / Math.max(1, g.possible)) * 100) >= Number(test.passMark || 0);
      const stored = {
        ...(attempt as Record<string, unknown>),
        autoScore: g.autoScore, totalScore, passed,
        status: g.needsManual > 0 ? 'submitted' : 'graded',
        submittedAt: new Date().toISOString(),
      };
      const { error } = await admin.from('giinmeet_test_attempts').upsert({
        id: attemptId, test_id: inv.test_id,
        candidate_email: asText(attempt.candidateEmail).toLowerCase(),
        status: stored.status as string, data: stored,
      });
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      await admin.from('giinmeet_test_invitations').update({
        data: { ...(inv.data || {}), status: 'finished', finishedAt: new Date().toISOString() },
      }).eq('token', token);
      let certificate: Record<string, unknown> | null = null;
      if (passed && test.certificateOn && !test.practice) {
        const code = `GM-CERT-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
        certificate = {
          id: `cert_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          code, testId: inv.test_id, attemptId,
          candidateName: attempt.candidateName || '', candidateEmail: attempt.candidateEmail || '',
          testTitle: test.title || '', scorePercent: Math.round((Number(totalScore || 0) / Math.max(1, g.possible)) * 100),
          issuedAt: new Date().toISOString(), emailed: false,
        };
        const { data: existing } = await admin
          .from('giinmeet_test_certificates').select('id').eq('attempt_id', attemptId).maybeSingle();
        if (!existing) {
          await admin.from('giinmeet_test_certificates').insert({
            id: certificate.id as string, test_id: inv.test_id, attempt_id: attemptId, data: certificate,
          });
        }
      }
      return jsonWithSecurity({ ok: true, autoScore: g.autoScore, totalScore, passed, certificate });
    }

    // ---- candidate: result ----
    if (action === 'result') {
      const inv = await loadInvitation(admin, token);
      if (!inv) return errorWithSecurity('NOT_FOUND', 'That test link is not valid.', 404);
      const attemptId = asText(body.attemptId);
      const { data: row, error } = await admin
        .from('giinmeet_test_attempts').select('*').eq('id', attemptId).maybeSingle();
      if (error && isMissingTable(error)) return notConfigured();
      if (!row) return errorWithSecurity('NOT_FOUND', 'That attempt was not found.', 404);
      if (row.test_id !== inv.test_id) return errorWithSecurity('UNAUTHORISED', 'That attempt is not yours.', 401);
      return jsonWithSecurity({ ok: true, attempt: row.data || {} });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown test action.', 400);
  } catch (e: any) {
    if (String(e?.message || '') === 'PAYLOAD_TOO_LARGE') {
      return errorWithSecurity('BAD_REQUEST', 'That request is too large.', 400);
    }
    return internalError(TAG, e);
  }
}
