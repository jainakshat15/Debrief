/** Minimal, React-free HTML email layout. All interpolated values must go through `esc()`. */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** Only http(s) links are rendered as buttons. */
export function safeUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : '#';
}

/** A titled list block (digests): "Messages" → three lines, each optionally linked. */
export interface EmailSection {
  heading: string;
  items: { text: string; url?: string }[];
  /** Shown under the list, e.g. "and 4 more". */
  more?: string;
}

function sectionHtml(s: EmailSection): string {
  const items = s.items
    .map((i) => {
      const text = esc(i.text);
      const inner = i.url
        ? `<a href="${esc(safeUrl(i.url))}" style="color:#0f766e;text-decoration:none">${text}</a>`
        : text;
      return `<li style="margin:0 0 6px;line-height:1.5">${inner}</li>`;
    })
    .join('');
  const more = s.more ? `<p style="margin:0 0 8px;font-size:13px;color:#5b6472">${esc(s.more)}</p>` : '';
  return `<h2 style="margin:24px 0 8px;font-size:16px">${esc(s.heading)}</h2><ul style="margin:0 0 8px;padding-left:20px">${items}</ul>${more}`;
}

export function layout({
  preheader,
  heading,
  paragraphs,
  sections = [],
  action,
  footer,
}: {
  preheader: string;
  heading: string;
  paragraphs: string[];
  sections?: EmailSection[];
  action?: { label: string; url: string };
  footer?: string;
}): string {
  const body =
    paragraphs.map((p) => `<p style="margin:0 0 16px;line-height:1.55">${esc(p)}</p>`).join('') +
    sections.map(sectionHtml).join('');
  const button = action
    ? `<p style="margin:24px 0"><a href="${esc(safeUrl(action.url))}" style="background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:600">${esc(action.label)}</a></p>
       <p style="margin:0 0 16px;font-size:13px;color:#5b6472">If the button doesn't work, copy this link: <br><span style="word-break:break-all">${esc(safeUrl(action.url))}</span></p>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#f4f6f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2433">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td>
<p style="margin:0 0 24px;font-weight:700;color:#0f766e;font-size:18px">Debrief</p>
<h1 style="margin:0 0 16px;font-size:22px">${esc(heading)}</h1>
${body}${button}
<p style="margin:32px 0 0;font-size:12px;color:#5b6472">${esc(footer ?? "You're receiving this because of your Debrief account.")}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function textVersion(
  heading: string,
  paragraphs: string[],
  action?: { label: string; url: string },
  sections: EmailSection[] = [],
): string {
  return [
    heading,
    '',
    ...paragraphs,
    ...sections.flatMap((s) => [
      '',
      s.heading,
      ...s.items.map((i) => `- ${i.text}${i.url ? ` (${safeUrl(i.url)})` : ''}`),
      ...(s.more ? [s.more] : []),
    ]),
    ...(action ? ['', `${action.label}: ${safeUrl(action.url)}`] : []),
  ].join('\n');
}
