import type { AiOutline } from '../schemas';

/**
 * A rule-based outline reader for plain syllabus text: lines that look like headings ("Unit 2: Graphs",
 * "Chapter 3 – Rotation", "## Graphs", a line ending with ":") start chapters; bullets, numbered items and the other
 * lines become topics; comma/semicolon lists split into topics. Used when the AI provider is the offline fake (dev
 * and demos), so the import flow still produces something meaningful without a model.
 */
const HEADING = /^(?:#{1,3}\s+|(?:unit|chapter|module|part|section|week)\s*[\divxlc]+\s*[:.\-–—)]?\s*)(.*)$/i;
const BULLET = /^(?:[-*•▪◦]|\d+(?:\.\d+)*[.)]|[a-z][.)])\s+/i;

const clean = (s: string) =>
  s
    .replace(BULLET, '')
    .replace(/^#{1,3}\s+/, '')
    .replace(/[:;.,\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

export function heuristicOutline(text: string, subjectName: string): AiOutline {
  const chapters: AiOutline['chapters'] = [];
  let current: AiOutline['chapters'][number] | null = null;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = HEADING.exec(line);
    const isHeading = Boolean(heading) || (/:\s*$/.test(line) && !BULLET.test(line) && line.length < 80);
    if (isHeading) {
      const name = clean(heading?.[1] || line) || clean(line);
      if (!name) continue;
      current = { name: name.slice(0, 160), topics: [] };
      chapters.push(current);
      continue;
    }
    if (!current) {
      current = { name: subjectName.slice(0, 160) || 'Chapter 1', topics: [] };
      chapters.push(current);
    }
    const body = clean(line);
    const parts = body.length > 60 && /[,;]/.test(body) ? body.split(/[,;]/) : [body];
    for (const p of parts.map(clean).filter(Boolean)) {
      if (current.topics.length < 60) current.topics.push(p.slice(0, 160));
    }
  }
  return { subjectName: subjectName || 'Subject', chapters: chapters.filter((c) => c.name).slice(0, 60) };
}

/** A generic starting outline from just a subject name (offline fallback for "Draft with AI"). */
export function starterOutline(subjectName: string): AiOutline {
  return {
    subjectName,
    chapters: [
      { name: `Foundations of ${subjectName}`, topics: ['Key terms and ideas', 'Worked examples', 'Common mistakes'] },
      { name: 'Core methods', topics: ['Method 1', 'Method 2', 'Practice problems'] },
      { name: 'Applications and revision', topics: ['Real-world problems', 'Mixed practice', 'Revision test'] },
    ],
  };
}
