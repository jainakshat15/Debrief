import { Download, ExternalLink, FileText } from 'lucide-react';
import { Button, Card, Markdown } from '@/components/ui';
import type { ContentBody } from '@/db/schema/content';

/**
 * Read-only rendering of a content item's body (teacher preview and the student viewer for text types). Server-safe:
 * no hooks; solutions use <details> so they work without JS. Interactive flashcard study lives in the student
 * components. Markdown is rendered safely (no raw HTML).
 */
export function ContentBodyView({
  body,
  fileId,
  fileName,
  mode = 'preview',
}: {
  body: ContentBody | null;
  fileId?: string | null;
  fileName?: string | null;
  /** `preview` (teacher) shows every answer; `student` hides solutions behind "Show answer". */
  mode?: 'preview' | 'student';
}) {
  if (!body) return <p className="text-small text-ink-3">Nothing here yet.</p>;
  switch (body.type) {
    case 'notes':
    case 'cheatsheet':
    case 'case_study':
      return (
        <div className="grid gap-5">
          {body.sections.map((s, i) => (
            <section key={i} className="grid gap-2">
              {s.heading ? <h3 className="text-h4 text-ink">{s.heading}</h3> : null}
              <Markdown headingOffset={3}>{s.body}</Markdown>
            </section>
          ))}
        </div>
      );
    case 'flashcards':
      return (
        <ol className="grid gap-2 sm:grid-cols-2" aria-label="Flashcards">
          {body.cards.map((c, i) => (
            <li key={i}>
              <Card variant="soft" padding="sm" className="grid gap-1">
                <span className="text-caption text-ink-3">Card {i + 1}</span>
                <span className="font-semibold text-ink">{c.front}</span>
                <span className="text-small text-ink-2">{c.back}</span>
              </Card>
            </li>
          ))}
        </ol>
      );
    case 'practice':
      return (
        <ol className="grid gap-4" aria-label="Problems">
          {body.problems.map((p, i) => (
            <li key={i} className="grid gap-2 rounded-md border border-line bg-surface p-4">
              <span className="eyebrow">Problem {i + 1}</span>
              <Markdown headingOffset={3}>{p.prompt}</Markdown>
              {p.hint ? (
                mode === 'preview' ? (
                  <p className="text-small text-ink-2">
                    <span className="font-semibold">Hint:</span> {p.hint}
                  </p>
                ) : (
                  <details className="text-small text-ink-2">
                    <summary className="cursor-pointer font-semibold text-accent-ink">Show hint</summary>
                    <p className="mt-1">{p.hint}</p>
                  </details>
                )
              ) : null}
              {p.solution ? (
                <details open={mode === 'preview'} className="rounded-sm bg-surface-2 p-3 text-small">
                  <summary className="cursor-pointer font-semibold text-accent-ink">
                    {mode === 'preview' ? 'Worked answer' : 'Show answer'}
                  </summary>
                  <div className="mt-2">
                    <Markdown headingOffset={4}>{p.solution}</Markdown>
                  </div>
                </details>
              ) : null}
            </li>
          ))}
        </ol>
      );
    case 'file':
      return (
        <div className="grid gap-3">
          <Card variant="soft" padding="sm" className="flex flex-wrap items-center gap-3">
            <FileText aria-hidden className="size-6 text-ink-3" />
            <div className="grid min-w-0 flex-1">
              <span className="truncate font-semibold text-ink">{fileName ?? 'Uploaded file'}</span>
              <span className="text-caption text-ink-3">Uploaded by your teacher</span>
            </div>
            {fileId ? (
              <Button asChild size="sm" iconLeft={<Download aria-hidden />}>
                <a href={`/api/files/${fileId}`}>Download</a>
              </Button>
            ) : null}
          </Card>
          {body.note ? <p className="text-body text-ink-2">{body.note}</p> : null}
        </div>
      );
    case 'link':
      return (
        <div className="grid gap-3">
          <Card variant="soft" padding="sm" className="flex flex-wrap items-center gap-3">
            <ExternalLink aria-hidden className="size-5 text-ink-3" />
            <span className="min-w-0 flex-1 truncate text-small text-ink-2">{body.url}</span>
            <Button asChild size="sm" variant="primary">
              <a href={body.url} target="_blank" rel="noopener noreferrer nofollow">
                Open link<span className="sr-only"> (opens in new tab)</span>
              </a>
            </Button>
          </Card>
          {body.note ? <p className="text-body text-ink-2">{body.note}</p> : null}
        </div>
      );
    case 'quiz':
      return <p className="text-small text-ink-3">Open the quiz to see its questions.</p>;
  }
}
