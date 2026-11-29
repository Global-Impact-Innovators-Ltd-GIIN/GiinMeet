// Parity Wave B (Calls): call favourites, server side.
// POST { action, accessToken, ... }
//   action 'list' {} -> the caller's favourites, newest first.
//   action 'add' { contactUserId?, contactName, contactPhone? }
//   action 'remove' { contactUserId?, contactName? }
// A favourite is keyed on the contact's user id when the contact is a
// GiinMeet user; a phone-only favourite falls back to the name.
// Every call needs a signed-in caller; without one it answers 401.
// A missing table answers NOT_CONFIGURED, never a fake list.
import { NextRequest } from 'next/server';
import {
  checkRateLimit,
  cleanText,
  errorWithSecurity,
  getAdminClient,
  getCaller,
  internalError,
  isUuid,
  jsonWithSecurity,
  readJsonBody,
} from '../../_lib/security';

const TABLE_MISSING = 'Call favourites need the Calls database setup first (run giinmeet_parity_calls.sql).';

function toFavourite(r: any) {
  return {
    id: r.id,
    contactUserId: r.contact_user_id,
    contactName: r.contact_name,
    contactPhone: r.contact_phone,
    createdAt: r.created_at,
  };
}

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimit(req, 'calls-favourites', 60, 60 * 1000);
    if (limited) return limited;
    const body = await readJsonBody(req);
    const admin = getAdminClient();
    if (!admin) {
      return errorWithSecurity('SERVER_MISCONFIGURED', 'The video service is not configured on this server.', 500);
    }
    const user = await getCaller(admin, body.accessToken as string | undefined);
    if (!user) {
      return errorWithSecurity('UNAUTHORIZED', 'Sign in to see your call favourites.', 401);
    }
    const action = cleanText(body.action, 20) || 'list';

    if (action === 'list') {
      const { data, error } = await admin
        .from('call_favourites')
        .select('id, contact_user_id, contact_name, contact_phone, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING, favourites: [] });
      }
      return jsonWithSecurity({ ok: true, favourites: ((data || []) as any[]).map(toFavourite) });
    }

    if (action === 'add') {
      const contactUserId = typeof body.contactUserId === 'string' && isUuid(body.contactUserId) ? body.contactUserId : null;
      const contactName = cleanText(body.contactName, 120);
      if (!contactName) {
        return errorWithSecurity('BAD_REQUEST', 'A name is required to save a favourite.', 400);
      }
      const { data, error } = await admin
        .from('call_favourites')
        .upsert(
          [{ user_id: user.id, contact_user_id: contactUserId, contact_name: contactName, contact_phone: cleanText(body.contactPhone, 40) }],
          { onConflict: 'user_id,contact_user_id' },
        )
        .select('id, contact_user_id, contact_name, contact_phone, created_at')
        .maybeSingle();
      if (error || !data) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true, favourite: toFavourite(data) });
    }

    if (action === 'remove') {
      const contactUserId = typeof body.contactUserId === 'string' && isUuid(body.contactUserId) ? body.contactUserId : null;
      const contactName = cleanText(body.contactName, 120);
      let query = admin.from('call_favourites').delete().eq('user_id', user.id);
      if (contactUserId) query = query.eq('contact_user_id', contactUserId);
      else if (contactName) query = query.eq('contact_name', contactName);
      else return errorWithSecurity('BAD_REQUEST', 'A favourite to remove is required.', 400);
      const { error } = await query;
      if (error) {
        return jsonWithSecurity({ ok: false, reason: 'NOT_CONFIGURED', message: TABLE_MISSING });
      }
      return jsonWithSecurity({ ok: true });
    }

    return errorWithSecurity('BAD_REQUEST', 'That favourites action is not known.', 400);
  } catch (err) {
    return internalError('Calls Favourites API', err);
  }
}
