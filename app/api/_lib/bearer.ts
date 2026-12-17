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

// Names a client might use to put a session token in a web address.
const URL_TOKEN_NAMES = ['accessToken', 'access_token'];

export function urlCarriesSessionToken(searchParams: { has(name: string): boolean }): boolean {
  return URL_TOKEN_NAMES.some((n) => searchParams.has(n));
}
