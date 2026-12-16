// Poll results as a table, so the host can download them (PDF, Word or
// Excel) with the same download menu the questions already use.
//
// One row per option. A quiz's correct answer is only included once the
// poll is closed, the same rule the screen follows, so a download can
// never leak an answer while people are still voting.
import type { TableExportData } from './tableExport';

export interface ExportablePoll {
  id: string;
  question: string;
  options: string[];
  votes: number[];
  isQuiz?: boolean;
  correctOption?: number | null;
  isClosed?: boolean;
}

export function pollResultsTable(polls: ExportablePoll[], meta: { meetingTitle: string; meetingId: string; dateLabel: string }): TableExportData {
  const rows: (string | number)[][] = [];
  polls.forEach((p, i) => {
    const votes = Array.isArray(p.votes) ? p.votes : [];
    const total = votes.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
    (p.options || []).forEach((opt, idx) => {
      const v = Number.isFinite(votes[idx]) ? votes[idx] : 0;
      const pct = total > 0 ? Math.round((v / total) * 100) + '%' : '0%';
      const reveal = !!p.isQuiz && !!p.isClosed && p.correctOption === idx;
      rows.push([i + 1, idx === 0 ? p.question : '', opt, v, pct, reveal ? 'Correct answer' : '']);
    });
  });
  return {
    title: 'Poll results, ' + meta.meetingTitle,
    subtitle: meta.dateLabel + ' · ' + polls.length + (polls.length === 1 ? ' poll' : ' polls'),
    headers: ['#', 'Poll', 'Option', 'Votes', 'Share', 'Quiz'],
    rows,
    filenameBase: 'giinmeet-polls-' + String(meta.meetingId).slice(0, 8),
  };
}
