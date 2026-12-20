// Builds the Authorization header the API reads the session token from.
// The token is never put in the web address (see app/api/_lib/bearer.ts).
// The guest token from an interview invite link goes in its own header, again never in the address of the API call.
export function guestHeader(token?: string | null): Record<string, string> {
  return token ? { 'X-Interview-Token': token } : {};
}

export function authHeader(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
