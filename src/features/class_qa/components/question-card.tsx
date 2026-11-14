'use client';

import { CheckCheck, Send, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Avatar, Badge, Button, Card, CardBody, Checkbox, Link, Switch, Textarea, cn } from '@/components/ui';
import { toast } from '@/components/ui/toast';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { fmtClock } from '@/features/recording/ui';
import { answerQuestionAction, resolveQuestionAction, setVisibilityAction, suggestAnswerAction } from '../actions';
import type { QuestionView } from '../server/service';

function ago(iso: string, now: number): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

const STATUS: Record<QuestionView['status'], { label: string; tone: 'warning' | 'success' | 'neutral' }> = {
  open: { label: 'Waiting for your reply', tone: 'warning' },
  answered: { label: 'Answered', tone: 'success' },
  resolved: { label: 'Resolved', tone: 'neutral' },
};

/** One question with its replies; teachers answer here (AI suggestion, share with the class, resolve). */
export function QuestionCard({
  q,
  teacher,
  showClass,
  now,
  highlighted,
}: {
  q: QuestionView;
  teacher: boolean;
  showClass: boolean;
  now: number;
  highlighted?: boolean;
}) {
  const router = useRouter();
  const [answer, setAnswer] = useState(q.aiSuggestion ?? '');
  const [makePublic, setMakePublic] = useState(q.isPublic);
  const [busy, setBusy] = useState<'send' | 'suggest' | null>(null);
  const status = teacher ? STATUS[q.status] : q.status === 'open' ? { label: 'Waiting for a reply', tone: 'warning' as const } : STATUS[q.status];

  const suggest = async () => {
    setBusy('suggest');
    const res = await suggestAnswerAction({ questionId: q.id });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error.message);
    setAnswer(res.data.suggestion);
    toast.info('Suggested answer added. Edit it before sending.');
  };

  const send = async () => {
    if (!answer.trim()) return void toast.warning('Write an answer first.');
    setBusy('send');
    const res = await answerQuestionAction({ questionId: q.id, body: answer, makePublic });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error.message);
    toast.success(`Answer sent to ${q.author.split(' ')[0]}`);
    setAnswer('');
    router.refresh();
  };

  return (
    <Card id={`q-${q.id}`} className={cn(highlighted && 'ring-2 ring-accent')}>
      <CardBody>
        <div className="grid gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Avatar name={q.author} size="sm" decorative />
              <div className="grid min-w-0">
                <span className="text-small">
                  <b>{q.mine ? 'You' : q.author}</b>
                  <span className="text-ink-3">
                    {q.atSec !== null ? ` asked at ${fmtClock(q.atSec)}` : ' asked'} · {ago(q.createdAt, now)}
                  </span>
                </span>
                {showClass && (
                  <Link href={teacher ? `/teach/classes/${q.classId}` : `/learn/classes/${q.classId}`} variant="muted" className="truncate text-caption">
                    {q.classTitle}
                  </Link>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {q.isPublic && <Badge tone="info" size="sm">Shared with the class</Badge>}
              <Badge tone={status.tone} size="sm">
                {status.label}
              </Badge>
            </div>
          </div>
          <p className="text-body text-ink">{q.text}</p>
          {q.replies.map((r) => (
            <div key={r.id} className="grid gap-1 rounded-md border-s-2 border-accent bg-surface-2 px-3 py-2">
              <span className="text-caption text-ink-3">
                <b className="text-ink">{r.author}</b> {r.byTeacher ? '· Teacher' : ''} · {ago(r.createdAt, now)}
              </span>
              <p className="text-small whitespace-pre-line text-ink">{r.body}</p>
            </div>
          ))}
          {teacher && (
            <div className="grid gap-2">
              {q.status === 'open' && (
                <>
                  <Textarea aria-label={`Answer to ${q.author}`} value={answer} placeholder="Write your answer" onChange={(e) => setAnswer(e.target.value)} />
                  <Checkbox
                    label="Show this question and answer to the class"
                    description="Other students in the class see it on the summary. The student’s name is shown."
                    checked={makePublic}
                    onCheckedChange={(v) => setMakePublic(v === true)}
                  />
                </>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {q.status !== 'open' ? (
                  <Switch
                    size="sm"
                    label="Shared with the class"
                    checked={q.isPublic}
                    onCheckedChange={async (v) => {
                      const res = await setVisibilityAction({ questionId: q.id, isPublic: v });
                      if (!res.ok) return void toast.error(res.error.message);
                      toast.success(v ? 'Now visible to the class' : 'Now only the student sees it');
                      router.refresh();
                    }}
                  />
                ) : (
                  <Button size="sm" variant="ghost" iconLeft={<Sparkles />} loading={busy === 'suggest'} onClick={suggest}>
                    Suggest an answer
                  </Button>
                )}
                <div className="flex flex-wrap gap-2">
                  {q.status !== 'resolved' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      iconLeft={<CheckCheck />}
                      onClick={async () => {
                        const res = await resolveQuestionAction({ questionId: q.id });
                        if (!res.ok) return void toast.error(res.error.message);
                        toast.success('Marked as resolved');
                        router.refresh();
                      }}
                    >
                      Mark resolved
                    </Button>
                  )}
                  {q.status === 'open' && (
                    <Button size="sm" variant="primary" iconLeft={<Send />} loading={busy === 'send'} onClick={send}>
                      Send answer
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </CardBody>
    </Card>
  );
}
