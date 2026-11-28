// Phase 4 (B3), saved chat export. Pure functions only, no React,
// no network, so the meeting room and the dashboard record panel
// download exactly the same file.

// One chat line: "[time] Sender: text". File messages already carry
// their own text, so they export as they read.
export interface SavedChatLine {
  sender: string;
  text: string;
  time: string;
}

export const buildSavedChatText = (meetingTitle: string, lines: SavedChatLine[]): string => {
  const header = [
    `GiinMeet saved chat${meetingTitle ? ` - ${meetingTitle}` : ''}`,
    `Saved ${new Date().toLocaleString()}`,
    `Messages: ${lines.length}`,
    '',
  ];
  return [...header, ...lines.map((l) => `[${l.time}] ${l.sender}: ${l.text}`)].join('\n');
};

export const downloadSavedChat = (meetingTitle: string, lines: SavedChatLine[]): void => {
  const text = buildSavedChatText(meetingTitle, lines);
  const safeTitle = (meetingTitle || 'meeting').replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60) || 'meeting';
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `giinmeet-chat-${safeTitle}-${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
