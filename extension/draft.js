/** The quick draft transcript, made from the meeting's own captions. */
export const LANGUAGES = { en: 'English', hi: 'Hindi', mix: 'Hindi and English mix' };

const stamp = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};

/** Captions keep one long block per speaker. Cuts them into readable lines, each with the time it was said. */
export function draftLines(captions) {
  const out = [];
  for (const c of captions) {
    const when = (i) => c.marks.reduce((t, [n, at]) => (n <= i ? at : t), c.start);
    let from = 0;
    while (from < c.text.length) {
      let to = c.text.length;
      if (to - from > 220) {
        const part = c.text.slice(from, from + 220);
        const sentence = Math.max(...['. ', '? ', '! ', '। '].map((x) => part.lastIndexOf(x))) + 1;
        const cut = sentence > 60 ? sentence : part.lastIndexOf(' ');
        to = from + (cut > 1 ? cut : 220);
      }
      const text = c.text.slice(from, to).trim();
      if (text) out.push({ start: when(from), name: c.name, text });
      from = to;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function draftText(item, data) {
  const lines = draftLines(data.captions ?? []);
  return [
    item.title || 'Class',
    new Date(item.startedAt).toLocaleString(),
    `Class language: ${LANGUAGES[item.lang] ?? 'not set'}`,
    '',
    'DRAFT TRANSCRIPT (from Google Meet captions, may contain mistakes)',
    ...(lines.length
      ? lines.map((l) => `${stamp(l.start)}  ${l.name}: ${l.text}`)
      : ['No captions were saved for this class.', '', 'Details to send to support:', data.diag ?? 'Google Meet was not seen.']),
    '',
    'WHO SPOKE WHEN',
    ...data.turns.map(
      (t) => `${stamp(t.startMs)} - ${stamp(t.endMs)}  ${data.participants[t.speaker]?.name ?? 'Unknown speaker'}`,
    ),
    '',
  ].join('\n');
}
