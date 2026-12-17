import { NextRequest, NextResponse } from 'next/server';
import { urlCarriesSessionToken } from './app/api/_lib/bearer';

// Refuses any API request that carries a session token in its web address.
//
// Web addresses are written to server logs, browser history and Referer
// headers, so a token in one is a token leaked. Clients must send
//   Authorization: Bearer <token>
// (see app/api/_lib/bearer.ts). The value is never echoed back or logged here.
export function proxy(req: NextRequest) {
  if (urlCarriesSessionToken(req.nextUrl.searchParams)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'TOKEN_IN_URL',
        message: 'Send the session token in the Authorization header, not in the web address. Reload the app to get the latest version.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return NextResponse.next();
}

export const config = {
  matcher: '/api/:path*',
};
