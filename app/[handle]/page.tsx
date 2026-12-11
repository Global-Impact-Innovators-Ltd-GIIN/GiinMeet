import { redirect } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { MEETING_CODE_RE } from '../../src/utils/meetingCode';
import { resolveMeetingCode } from '../api/_lib/resolveMeetingCode';

// Phase C1 (25), the pretty personal-room link.
//
// https://giinmeet.nimdaukus.com/<handle> is a short, memorable alias for
// the in-app room link (/#/room/<handle>). This page only validates the
// handle and sends the browser to the room link; the room itself is
// resolved server-side by /api/rooms/resolve and the normal join flow
// (passcode gate + waiting room for everyone except the host) takes over
// from there. Static routes (/superadmin, /api/*) take precedence over
// this dynamic segment, and reserved words are refused here.
const RESERVED = new Set(['superadmin', 'api', 'dashboard', 'join', 'room', 'login', 'signup', 's']);

export default async function PersonalRoomHandlePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const slug = (handle || '').toLowerCase();
  // Short meeting link: /abc-defg-hij resolves to the meeting.
  if (MEETING_CODE_RE.test(slug)) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (url && serviceKey) {
      const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
      const meetingId = await resolveMeetingCode(admin, slug);
      if (meetingId) redirect(`/#/join?id=${meetingId}`);
    }
    redirect('/#/join?error=link');
  }
  if (!/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(slug) || RESERVED.has(slug)) {
    redirect('/');
  }
  redirect(`/#/room/${slug}`);
}
