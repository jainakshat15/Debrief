const MAX_NOTE = 600;

/** The message a teacher sends to students: a bold title, an optional note, and the link. */
export function whatsAppMessage(title: string, note: string | null | undefined, url: string): string {
  const clean = note?.trim() ?? '';
  const short = clean.length > MAX_NOTE ? `${clean.slice(0, MAX_NOTE).replace(/\s+\S*$/, '')}…` : clean;
  // A star inside the title would end the bold text early.
  return [`*${title.replace(/\*/g, '').trim()}*`, short, url].filter(Boolean).join('\n\n');
}

/** Opens WhatsApp with the message typed; the teacher picks the chat and sends it. Nothing is sent by Debrief. */
export function whatsAppHref(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
