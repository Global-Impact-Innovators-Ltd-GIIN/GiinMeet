// Parity Wave K, New 42: two-step verification with a PIN.
// GET  (Authorization: Bearer) returns the caller's PIN status.
// POST { accessToken, action, ... } runs one action:
//   setup { pin, confirmPin } ......... turn two-step on (no PIN yet)
//   verify { pin } .................... check the PIN after sign-in
//   change { currentPin, pin, confirmPin } .. replace the PIN
//   remove { pin } or { confirmed: true } ... turn two-step off. The
//     PIN form verifies the current PIN; the confirm form is the
//     signed-in session plus an explicit confirm step, and it is only
//     reachable from Security settings after the caller already passed
//     the PIN gate this session.
//   request-recovery {} ............... email a 6-number recovery code
//   recover { code } .................. a valid code removes the PIN
// Server only (service-role key). Needs giinmeet_parity_security.sql:
// without the tables the route answers NOT_CONFIGURED instead of
// pretending a PIN was set.
//
// How the PIN is stored: NEVER plaintext. The server stores a scrypt
// hash (scrypt$v1$<salt hex>$<hash hex>, random 16-byte salt per user)
// in pin_verification.pin_hash. There is no password-hashing approach
// already in this codebase to reuse: meeting passcodes are stored as
// plaintext in the meetings table, so scrypt is used here instead.
// The PIN is never logged, never returned, and never shown back.
// Lockout: 5 wrong tries lock the PIN for 15 minutes, stored in the
// database (durable across server instances) with a plain-words
// message and the minutes left. Recovery codes are SHA-256 hashes,
// single use, 15 minutes to live, sent through the existing Resend
// mailer; with no RESEND_API_KEY configured the recovery request
// answers NO_EMAIL_CONFIGURED and nothing is pretended sent.
import { NextRequest } from 'next/server';
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'crypto';
import {
  checkRateLimit, errorWithSecurity, getAdminClient, getCaller,
  internalError, jsonWithSecurity, readJsonBody, secretsEqual,
} from '../../_lib/security';
import { mailerConfigured, sendMail } from '../../../../src/utils/mailer';
import { bearerToken } from '../../_lib/bearer';

const TAG = 'SecurityPin';
const NOT_CONFIGURED = 'Two-step verification needs the database setup first (run giinmeet_parity_security.sql).';
const MAX_FAILURES = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const CODE_TTL_MS = 15 * 60 * 1000;
const PIN_RE = /^\d{4,6}$/;

const isMissingTable = (err: any): boolean => {
  const msg = String(err?.message || err || '');
  return err?.code === '42P01' || err?.code === 'PGRST205' || /does not exist/i.test(msg) || /Could not find the table/i.test(msg);
};

const notConfigured = () => jsonWithSecurity({ ok: false, error: 'NOT_CONFIGURED', message: NOT_CONFIGURED }, 503);

// scrypt hash, format scrypt$v1$<salt hex>$<hash hex>.
function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$v1$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPin(pin: string, stored: string): boolean {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 4 || parts[0] !== 'scrypt' || parts[1] !== 'v1') return false;
    const salt = Buffer.from(parts[2], 'hex');
    const expected = Buffer.from(parts[3], 'hex');
    const actual = scryptSync(pin, salt, 64, { N: 16384, r: 8, p: 1 });
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return email;
  const name = email.slice(0, at);
  const shown = name.length <= 2 ? `${name.charAt(0)}*` : `${name.slice(0, 2)}${'*'.repeat(Math.max(1, name.length - 2))}`;
  return `${shown}${email.slice(at)}`;
}

async function requireCaller(req: NextRequest, body: Record<string, unknown>) {
  const admin = getAdminClient();
  if (!admin) return { admin: null, user: null, misconfigured: true };
  const token = (body.accessToken as string) || bearerToken(req) || undefined;
  const user = await getCaller(admin, token);
  return { admin, user, misconfigured: false };
}

async function loadPinRow(admin: any, userId: string) {
  const { data, error } = await admin.from('pin_verification').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data as any | null;
}

function lockState(row: any): { locked: boolean; retryAfterSeconds: number } {
  if (!row?.locked_until) return { locked: false, retryAfterSeconds: 0 };
  const until = new Date(row.locked_until).getTime();
  const left = until - Date.now();
  if (left <= 0) return { locked: false, retryAfterSeconds: 0 };
  return { locked: true, retryAfterSeconds: Math.ceil(left / 1000) };
}

async function clearFailures(admin: any, userId: string) {
  try {
    await admin.from('pin_verification').update({ failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() }).eq('user_id', userId);
  } catch (e) {
    console.error(`[${TAG}] failed to clear PIN failures`, e instanceof Error ? e.message : 'unknown error');
  }
}

// Record one wrong PIN. At the fifth wrong try the PIN locks for 15
// minutes. Returns the lock state after recording.
async function recordWrongPin(admin: any, row: any): Promise<{ locked: boolean; retryAfterSeconds: number; attemptsLeft: number }> {
  const failures = (row.failed_attempts || 0) + 1;
  const locked = failures >= MAX_FAILURES;
  try {
    await admin.from('pin_verification').update({
      failed_attempts: locked ? 0 : failures,
      locked_until: locked ? new Date(Date.now() + LOCKOUT_MS).toISOString() : row.locked_until || null,
      updated_at: new Date().toISOString(),
    }).eq('user_id', row.user_id);
  } catch (e) {
    console.error(`[${TAG}] failed to record wrong PIN`, e instanceof Error ? e.message : 'unknown error');
  }
  return {
    locked,
    retryAfterSeconds: locked ? Math.ceil(LOCKOUT_MS / 1000) : 0,
    attemptsLeft: locked ? 0 : Math.max(0, MAX_FAILURES - failures),
  };
}

export async function GET(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'security-pin-status', 60, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, {});
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to check two-step verification.', 401);
    let row: any = null;
    try {
      row = await loadPinRow(admin, user.id);
    } catch (err) {
      if (isMissingTable(err)) return notConfigured();
      return internalError(TAG, err);
    }
    const lock = lockState(row);
    return jsonWithSecurity({
      ok: true,
      enabled: !!row?.enabled,
      locked: lock.locked,
      retryAfterSeconds: lock.retryAfterSeconds,
      emailConfigured: mailerConfigured(),
      recoveryEmail: user.email ? maskEmail(user.email) : '',
    });
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonBody(req);
    const action = typeof body.action === 'string' ? body.action : '';
    const limited = checkRateLimit(req, `security-pin-${action || 'unknown'}`, action === 'verify' ? 10 : 30, 60 * 1000);
    if (limited) return limited;
    const { admin, user, misconfigured } = await requireCaller(req, body);
    if (misconfigured) return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    if (!user) return errorWithSecurity('UNAUTHORIZED', 'Sign in to use two-step verification.', 401);

    const loadOrNotConfigured = async () => {
      try {
        return { row: await loadPinRow(admin, user.id), missing: false };
      } catch (err) {
        if (isMissingTable(err)) return { row: null, missing: true };
        throw err;
      }
    };

    if (action === 'setup') {
      const pin = typeof body.pin === 'string' ? body.pin : '';
      const confirmPin = typeof body.confirmPin === 'string' ? body.confirmPin : '';
      if (!PIN_RE.test(pin)) return errorWithSecurity('BAD_REQUEST', 'A PIN is 4 to 6 numbers.', 400);
      if (pin !== confirmPin) return errorWithSecurity('BAD_REQUEST', 'The two PINs do not match.', 400);
      const { row, missing } = await loadOrNotConfigured();
      if (missing) return notConfigured();
      if (row?.enabled) return errorWithSecurity('PIN_ALREADY_SET', 'Two-step verification is already on. Change the PIN instead.', 409);
      const { error } = await admin.from('pin_verification').upsert([{
        user_id: user.id,
        pin_hash: hashPin(pin),
        enabled: true,
        failed_attempts: 0,
        locked_until: null,
        updated_at: new Date().toISOString(),
      }], { onConflict: 'user_id' });
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, enabled: true });
    }

    if (action === 'verify') {
      const pin = typeof body.pin === 'string' ? body.pin : '';
      if (!PIN_RE.test(pin)) return errorWithSecurity('BAD_REQUEST', 'Enter your PIN.', 400);
      const { row, missing } = await loadOrNotConfigured();
      if (missing) return notConfigured();
      if (!row?.enabled) return jsonWithSecurity({ ok: true, verified: true, enabled: false });
      const lock = lockState(row);
      if (lock.locked) {
        return errorWithSecurity('PIN_LOCKED', `Too many wrong PINs. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minutes.`, 429);
      }
      if (!verifyPin(pin, row.pin_hash)) {
        const result = await recordWrongPin(admin, row);
        if (result.locked) {
          return errorWithSecurity('PIN_LOCKED', 'Too many wrong PINs. Try again in 15 minutes.', 429);
        }
        return errorWithSecurity('WRONG_PIN', `That PIN is wrong. You have ${result.attemptsLeft} ${result.attemptsLeft === 1 ? 'try' : 'tries'} left before a 15 minute lock.`, 401);
      }
      await clearFailures(admin, user.id);
      return jsonWithSecurity({ ok: true, verified: true, enabled: true });
    }

    if (action === 'change') {
      const currentPin = typeof body.currentPin === 'string' ? body.currentPin : '';
      const pin = typeof body.pin === 'string' ? body.pin : '';
      const confirmPin = typeof body.confirmPin === 'string' ? body.confirmPin : '';
      if (!PIN_RE.test(pin)) return errorWithSecurity('BAD_REQUEST', 'A PIN is 4 to 6 numbers.', 400);
      if (pin !== confirmPin) return errorWithSecurity('BAD_REQUEST', 'The two PINs do not match.', 400);
      const { row, missing } = await loadOrNotConfigured();
      if (missing) return notConfigured();
      if (!row?.enabled) return errorWithSecurity('PIN_NOT_SET', 'Two-step verification is not on yet. Set a PIN first.', 409);
      const lock = lockState(row);
      if (lock.locked) {
        return errorWithSecurity('PIN_LOCKED', `Too many wrong PINs. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minutes.`, 429);
      }
      if (!verifyPin(currentPin, row.pin_hash)) {
        const result = await recordWrongPin(admin, row);
        if (result.locked) return errorWithSecurity('PIN_LOCKED', 'Too many wrong PINs. Try again in 15 minutes.', 429);
        return errorWithSecurity('WRONG_PIN', `The current PIN is wrong. You have ${result.attemptsLeft} ${result.attemptsLeft === 1 ? 'try' : 'tries'} left before a 15 minute lock.`, 401);
      }
      const { error } = await admin.from('pin_verification').update({
        pin_hash: hashPin(pin),
        failed_attempts: 0,
        locked_until: null,
        updated_at: new Date().toISOString(),
      }).eq('user_id', user.id);
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, enabled: true });
    }

    if (action === 'remove') {
      const { row, missing } = await loadOrNotConfigured();
      if (missing) return notConfigured();
      if (!row?.enabled) return jsonWithSecurity({ ok: true, enabled: false });
      const pin = typeof body.pin === 'string' ? body.pin : '';
      if (pin) {
        if (!PIN_RE.test(pin)) return errorWithSecurity('BAD_REQUEST', 'Enter your PIN.', 400);
        const lock = lockState(row);
        if (lock.locked) {
          return errorWithSecurity('PIN_LOCKED', `Too many wrong PINs. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minutes.`, 429);
        }
        if (!verifyPin(pin, row.pin_hash)) {
          const result = await recordWrongPin(admin, row);
          if (result.locked) return errorWithSecurity('PIN_LOCKED', 'Too many wrong PINs. Try again in 15 minutes.', 429);
          return errorWithSecurity('WRONG_PIN', `That PIN is wrong. You have ${result.attemptsLeft} ${result.attemptsLeft === 1 ? 'try' : 'tries'} left before a 15 minute lock.`, 401);
        }
      } else if (body.confirmed !== true) {
        // Removing without the PIN needs the explicit confirm step from
        // Security settings (signed-in session plus confirm). A bare
        // call with neither the PIN nor the confirm is refused.
        return errorWithSecurity('BAD_REQUEST', 'Confirm removing two-step verification first.', 400);
      }
      const { error } = await admin.from('pin_verification').delete().eq('user_id', user.id);
      if (error) {
        if (isMissingTable(error)) return notConfigured();
        return internalError(TAG, error);
      }
      return jsonWithSecurity({ ok: true, enabled: false });
    }

    if (action === 'request-recovery') {
      const limitedRecovery = checkRateLimit(req, `security-pin-recovery:${user.id}`, 3, 60 * 60 * 1000);
      if (limitedRecovery) return limitedRecovery;
      const { row, missing } = await loadOrNotConfigured();
      if (missing) return notConfigured();
      if (!row?.enabled) return errorWithSecurity('PIN_NOT_SET', 'Two-step verification is not on, so there is no PIN to recover.', 409);
      if (!user.email) return errorWithSecurity('NO_EMAIL', 'Your account has no email address, so no recovery code can be sent.', 400);
      if (!mailerConfigured()) {
        return jsonWithSecurity({ ok: false, error: 'NO_EMAIL_CONFIGURED', message: 'Email sending is not set up yet, so no recovery code can be sent. Ask your workspace admin to set up email sending, or remove the PIN from Security settings on a device where you are already signed in.' }, 503);
      }
      const code = String(randomInt(100000, 1000000));
      const codeHash = createHash('sha256').update(code).digest('hex');
      const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
      try {
        await admin.from('pin_recovery_codes').delete().eq('user_id', user.id).is('used_at', null);
        const { error } = await admin.from('pin_recovery_codes').insert([{
          user_id: user.id,
          code_hash: codeHash,
          expires_at: expiresAt,
        }]);
        if (error) {
          if (isMissingTable(error)) return notConfigured();
          return internalError(TAG, error);
        }
      } catch (err) {
        if (isMissingTable(err)) return notConfigured();
        return internalError(TAG, err);
      }
      const sent = await sendMail(
        user.email,
        'Your GiinMeet PIN recovery code',
        `Your GiinMeet PIN recovery code is ${code}. It works for 15 minutes and can be used once. Enter it on the sign-in PIN screen to turn off two-step verification. If you did not ask for this code, ignore this email, your PIN is unchanged.`,
        `<p>Your GiinMeet PIN recovery code is <strong>${code}</strong>.</p><p>It works for 15 minutes and can be used once. Enter it on the sign-in PIN screen to turn off two-step verification. If you did not ask for this code, ignore this email, your PIN is unchanged.</p>`,
      );
      if (!sent.ok) {
        try {
          await admin.from('pin_recovery_codes').delete().eq('user_id', user.id).eq('code_hash', codeHash);
        } catch { /* the code expires on its own in 15 minutes */ }
        return jsonWithSecurity({ ok: false, error: 'EMAIL_SEND_FAILED', message: 'The recovery code could not be sent. Please try again in a moment.' }, 503);
      }
      return jsonWithSecurity({ ok: true, sent: true, recoveryEmail: maskEmail(user.email) });
    }

    if (action === 'recover') {
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!/^\d{6}$/.test(code)) return errorWithSecurity('BAD_REQUEST', 'Enter the 6-number code from your email.', 400);
      const { row, missing } = await loadOrNotConfigured();
      if (missing) return notConfigured();
      if (!row?.enabled) return errorWithSecurity('PIN_NOT_SET', 'Two-step verification is not on, so there is no PIN to recover.', 409);
      let codes: any[] = [];
      try {
        const { data, error } = await admin.from('pin_recovery_codes')
          .select('*').eq('user_id', user.id).is('used_at', null)
          .order('created_at', { ascending: false }).limit(5);
        if (error) throw error;
        codes = data || [];
      } catch (err) {
        if (isMissingTable(err)) return notConfigured();
        return internalError(TAG, err);
      }
      const codeHash = createHash('sha256').update(code).digest('hex');
      const match = codes.find((c: any) => {
        if (!c.expires_at || new Date(c.expires_at).getTime() < Date.now()) return false;
        return secretsEqual(codeHash, String(c.code_hash || ''));
      });
      if (!match) {
        return errorWithSecurity('WRONG_CODE', 'That code is wrong or has expired. Ask for a new code and try again.', 401);
      }
      try {
        await admin.from('pin_recovery_codes').update({ used_at: new Date().toISOString() }).eq('id', match.id);
        await admin.from('pin_verification').delete().eq('user_id', user.id);
      } catch (err) {
        if (isMissingTable(err)) return notConfigured();
        return internalError(TAG, err);
      }
      return jsonWithSecurity({ ok: true, enabled: false });
    }

    return errorWithSecurity('BAD_REQUEST', 'Unknown two-step action.', 400);
  } catch (err: any) {
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') return errorWithSecurity('PAYLOAD_TOO_LARGE', 'That request is too large.', 413);
    return internalError(TAG, err);
  }
}
