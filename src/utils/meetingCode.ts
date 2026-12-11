// Google Meet style meeting code (Suku, 2026-12-11):
// giinmeet.nimdaukus.com/abc-defg-hij
// Derived deterministically from the meeting id, so every copy
// invite button shows the same short link with no database lookup.
// The alphabet drops i, l and o so codes are easy to say and type.
// Resolving a code happens server-side only.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz';

export const MEETING_CODE_RE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

function hash64(input: string, seed: bigint): bigint {
  let h = seed;
  for (let i = 0; i < input.length; i++) {
    h ^= BigInt(input.charCodeAt(i));
    h = (h * 1099511628211n) & 0xffffffffffffffffn;
    h ^= h >> 29n;
  }
  return h;
}

export function meetingCodeForId(meetingId: string): string {
  const id = (meetingId || '').toLowerCase();
  let a = hash64(id, 1469598103934665603n);
  let b = hash64(id.split('').reverse().join(''), 1099511628211n);
  const letters: string[] = [];
  for (let i = 0; i < 10; i++) {
    const src = i % 2 === 0 ? a : b;
    letters.push(ALPHABET[Number(src % BigInt(ALPHABET.length))]);
    if (i % 2 === 0) a = a / BigInt(ALPHABET.length) + 97n;
    else b = b / BigInt(ALPHABET.length) + 131n;
  }
  return `${letters.slice(0, 3).join('')}-${letters.slice(3, 7).join('')}-${letters.slice(7).join('')}`;
}
