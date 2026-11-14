/**
 * Links in assistant answers. The model may only link to pages inside the app (`/teach/...`); any other markdown link
 * (which could come from text a student wrote, i.e. prompt injection) is shown as plain text. Pure.
 */
export function isAppHref(href: string): boolean {
  return /^\/teach(?:[/?#]|$)/.test(href) && !href.startsWith('//');
}

const MD_LINK = /\[([^\]\n]{1,300})\]\(\s*<?((?:[^()\s>]|\([^()\s]*\)){1,500})>?(?:\s+"[^"]*")?\s*\)/g;

export function safeAssistantMarkdown(text: string): string {
  return text.replace(MD_LINK, (whole, label: string, href: string) => (isAppHref(href) ? whole : label));
}

/** Pages of the things an action can create or change, by id prefix. */
const LINK_BY_PREFIX: Record<string, (id: string) => string> = {
  cls: (id) => `/teach/classes/${id}`,
  asg: (id) => `/teach/assignments/${id}`,
  stu: (id) => `/teach/students/${id}`,
  bat: (id) => `/teach/batches/${id}`,
  pln: (id) => `/teach/planner?plan=${id}`,
  cnv: (id) => `/teach/messages?c=${id}`,
  cnt: (id) => `/teach/library/${id}`,
};

const ID = /^([a-z]{2,4})_[0-9a-z]{8,40}$/;

/**
 * Best link to show after an action ran: an explicit `link`/`href` in the result, else the page of the first id in
 * it that we know how to open.
 */
export function linkFromResult(result: unknown, depth = 0): string | null {
  if (depth > 3 || result === null || typeof result !== 'object') {
    if (typeof result === 'string') {
      const m = ID.exec(result);
      const make = m?.[1] ? LINK_BY_PREFIX[m[1]] : undefined;
      return make ? make(result) : null;
    }
    return null;
  }
  if (Array.isArray(result)) {
    for (const item of result.slice(0, 5)) {
      const link = linkFromResult(item, depth + 1);
      if (link) return link;
    }
    return null;
  }
  const record = result as Record<string, unknown>;
  for (const key of ['link', 'href']) {
    const v = record[key];
    if (typeof v === 'string' && isAppHref(v)) return v;
  }
  const preferred = ['id', 'classId', 'assignmentId', 'planId', 'conversationId', 'studentId', 'itemId'];
  for (const key of preferred) {
    const link = linkFromResult(record[key], depth + 1);
    if (link) return link;
  }
  for (const value of Object.values(record)) {
    if (typeof value === 'object' && value !== null) {
      const link = linkFromResult(value, depth + 1);
      if (link) return link;
    }
  }
  return null;
}
