// Phase 6 (D1), meeting recap.
//
// One record that pulls together the pieces that already exist for a
// meeting, instead of rebuilding them: the recording link (a local
// recording registered with the meeting, GiinMeet has no cloud
// recording), the transcript, attendance, the questions that were
// asked, the saved chat, the polls, and the plain minutes. The recap
// itself stores nothing new: the server route reads the existing
// tables on every call, so the recap is always the current record.
//
// Pure functions only for the text form, so the server email and the
// dashboard download produce exactly the same file.

export interface RecapRecording {
  name: string;
  url?: string | null;
  note?: string | null;
}

export interface RecapAttendanceRow {
  name: string;
  joinedAt: string | null;
  leftAt: string | null;
  isLate: boolean;
}

export interface RecapQuestion {
  text: string;
  author: string;
  upvotes: number;
  answered: boolean;
  askedAt: string | null;
}

export interface RecapPoll {
  question: string;
  options: string[];
  isClosed: boolean;
}

export interface RecapData {
  meeting: { id: string; title: string; time: string | null; status: string | null };
  recordings: RecapRecording[];
  transcriptLineCount: number;
  transcriptAvailable: boolean;
  attendance: RecapAttendanceRow[];
  attendanceAvailable: boolean;
  questions: RecapQuestion[];
  questionsAvailable: boolean;
  savedChatMessageCount: number;
  savedChatAvailable: boolean;
  polls: RecapPoll[];
  pollsAvailable: boolean;
  minutesAvailable: boolean;
  minutesGeneratedAt: string | null;
  minutesSourceLines: number;
  summaryAvailable: boolean;
}

export function buildRecapText(recap: RecapData): string {
  const m = recap.meeting;
  const when = m.time ? new Date(m.time).toLocaleString() : '';
  const lines: string[] = [];
  lines.push(`Meeting recap: ${m.title}`);
  if (when) lines.push(`When: ${when}`);
  lines.push('');
  lines.push('This recap pulls together the record of this meeting: the recording, the transcript, attendance, the questions that were asked, and the saved chat. Each part comes from the meeting record itself, nothing here was rewritten.');
  lines.push('');
  lines.push('Recording');
  if (recap.recordings.length === 0) {
    lines.push('No recording was registered for this meeting. GiinMeet does not store cloud recordings, so a recording lives on the host device until the host registers it with the meeting record.');
  } else {
    for (const r of recap.recordings) {
      lines.push(`- ${r.name}${r.url ? ` (${r.url})` : ''}${r.note ? `, kept: ${r.note}` : ''}`);
    }
  }
  lines.push('');
  lines.push(`Transcript: ${recap.transcriptAvailable ? `${recap.transcriptLineCount} lines saved. Read the full transcript in the meeting record.` : 'No transcript was saved for this meeting (captions were off, or the meeting ended before the transcript was saved).'}`);
  lines.push('');
  lines.push('Attendance');
  if (!recap.attendanceAvailable || recap.attendance.length === 0) {
    lines.push('No attendance was recorded for this meeting.');
  } else {
    for (const a of recap.attendance) {
      const joined = a.joinedAt ? new Date(a.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
      const left = a.leftAt ? new Date(a.leftAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'still in the room at the end';
      lines.push(`- ${a.name}: joined ${joined}, left ${left}${a.isLate ? ' (late)' : ''}`);
    }
  }
  lines.push('');
  lines.push('Questions that were asked');
  if (!recap.questionsAvailable || recap.questions.length === 0) {
    lines.push('No questions were recorded for this meeting. Questions asked before this feature was added were not saved, because questions used to live only in the meeting room.');
  } else {
    for (const q of recap.questions) {
      lines.push(`- ${q.text} (asked by ${q.author}${q.upvotes ? `, ${q.upvotes} upvote${q.upvotes === 1 ? '' : 's'}` : ''}${q.answered ? ', answered' : ', not answered yet'})`);
    }
  }
  lines.push('');
  lines.push(`Saved chat: ${recap.savedChatAvailable ? `${recap.savedChatMessageCount} message${recap.savedChatMessageCount === 1 ? '' : 's'} saved with the meeting record.` : 'No saved chat for this meeting.'}`);
  lines.push('');
  lines.push('Polls');
  if (!recap.pollsAvailable || recap.polls.length === 0) {
    lines.push('No polls were run in this meeting.');
  } else {
    for (const p of recap.polls) {
      lines.push(`- ${p.question} (${p.options.join(', ')})${p.isClosed ? ' (closed)' : ''}`);
    }
  }
  lines.push('');
  lines.push(`Minutes: ${recap.minutesAvailable ? `plain minutes built from the transcript (${recap.minutesSourceLines} lines), generated ${recap.minutesGeneratedAt ? new Date(recap.minutesGeneratedAt).toLocaleString() : ''}.` : 'No plain minutes yet. Generate them from the transcript in the meeting record.'}`);
  if (recap.summaryAvailable) {
    lines.push('An AI summary is also in the meeting record.');
  }
  lines.push('');
  lines.push('See the full meeting record in GiinMeet: https://giinmeet.nimdaukus.com/#/dashboard');
  return lines.join('\n');
}

export function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadRecap(recap: RecapData): void {
  const safeTitle = (recap.meeting.title || 'meeting').replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60) || 'meeting';
  downloadTextFile(`giinmeet-recap-${safeTitle}-${new Date().toISOString().slice(0, 10)}.txt`, buildRecapText(recap));
}

export function downloadMinutes(title: string, minutesText: string): void {
  const safeTitle = (title || 'meeting').replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60) || 'meeting';
  downloadTextFile(`giinmeet-minutes-${safeTitle}-${new Date().toISOString().slice(0, 10)}.txt`, minutesText);
}
