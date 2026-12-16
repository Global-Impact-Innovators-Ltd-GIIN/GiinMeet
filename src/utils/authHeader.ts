// Builds the Authorization header the API reads the session token from.
// The token is never put in the web address (see app/api/_lib/bearer.ts).
export function authHeader(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
