// Reads the signed-in user's session token from the Authorization header.
//
// The token must never travel in the web address: addresses end up in server
// logs, browser history and Referer headers. Clients send
//   Authorization: Bearer <token>
// and the API reads it here. A token in the query string is refused by proxy.ts.

export function bearerToken(req: { headers: { get(name: string): string | null } }): string | undefined {
  const raw = req.headers.get('authorization') || '';
  const m = /^Bearer\s+(\S+)\s*$/i.exec(raw);
  return m ? m[1] : undefined;
}

// The interview invite link carries a guest token (a hash link, scoped to one interview). When the page calls the
// interview API it sends that token in this header, never in the web address of the API call.
export const INTERVIEW_TOKEN_HEADER = 'x-interview-token';

export function interviewGuestToken(req: { headers: { get(name: string): string | null } }): string | undefined {
  const raw = (req.headers.get(INTERVIEW_TOKEN_HEADER) || '').trim();
  return raw || undefined;
}

// A scheduling poll's secret link token goes in this header when the page asks the API for the poll.
export const POLL_TOKEN_HEADER = 'x-poll-token';

export function pollToken(req: { headers: { get(name: string): string | null } }): string {
  return (req.headers.get(POLL_TOKEN_HEADER) || '').trim();
}

// Names a client might use to put a session token in a web address.
const URL_TOKEN_NAMES = ['accessToken', 'access_token'];

export function urlCarriesSessionToken(searchParams: { has(name: string): boolean }): boolean {
  return URL_TOKEN_NAMES.some((n) => searchParams.has(n));
}
