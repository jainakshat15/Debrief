'use client';

import { Clock, Play, Send, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, CardBody, IconButton, Input, Textarea } from '@/components/ui';
import { toast } from '@/components/ui/toast';
// eslint-disable-next-line no-restricted-imports -- recording's public UI entry (see src/features/recording/ui.ts)
import { fmtClock, parseClock, useOptionalPlayer } from '@/features/recording/ui';
import { askQuestionAction } from '../actions';

/**
 * "Ask about 12:34": a question linked to a moment of the recording. Opens under the player with an editable time
 * ("Use current time", "Preview"), then goes to the teacher.
 */
export function AskComposer({
  classId,
  atSec,
  durationSec,
  teacherFirstName,
  onClose,
  onSent,
  withTime = true,
}: {
  classId: string;
  /** Ask about a moment; without a time (`withTime={false}`) it is a general question about the class. */
  withTime?: boolean;
  atSec: number;
  durationSec: number;
  teacherFirstName: string;
  onClose: () => void;
  onSent?: (id: string) => void;
}) {
  const router = useRouter();
  const player = useOptionalPlayer();
  const [at, setAt] = useState(fmtClock(atSec));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsed = () => {
    const t = parseClock(at);
    if (t === null || t > durationSec) {
      setError(`Enter a time between 0:00 and ${fmtClock(durationSec)}, like 12:34.`);
      return null;
    }
    return t;
  };

  const send = async () => {
    const t = withTime ? parsed() : null;
    if (withTime && t === null) return;
    if (!text.trim()) {
      setError('Write your question first.');
      return;
    }
    setBusy(true);
    const res = await askQuestionAction({ classId, atSec: t, text });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.fieldErrors?.text?.[0] ?? res.error.message);
      return;
    }
    toast.success(`Question sent to ${teacherFirstName}`);
    onSent?.(res.data.id);
    onClose();
    router.refresh();
  };

  return (
    <Card aria-label="Ask your teacher about a moment">
      <CardBody>
        <div className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <b className="text-small">{withTime ? `Ask ${teacherFirstName} about this moment` : `Ask ${teacherFirstName} a question`}</b>
            <IconButton label="Cancel question" icon={<X />} onClick={onClose} />
          </div>
          {withTime && <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-small text-ink-3">
              At
              <Input className="w-24 font-mono" aria-label="Time in the recording (minutes:seconds)" value={at} onChange={(e) => setAt(e.target.value)} />
            </label>
            {player && (
              <>
                <Button size="sm" variant="ghost" iconLeft={<Clock />} onClick={() => setAt(fmtClock(player.time))}>
                  Use current time
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<Play />}
                  onClick={() => {
                    const t = parsed();
                    if (t !== null) player.seek(t, true);
                  }}
                >
                  Preview
                </Button>
              </>
            )}
          </div>}
          <Textarea aria-label="Your question" rows={2} value={text} placeholder={`What would you like ${teacherFirstName} to explain?`} onChange={(e) => setText(e.target.value)} />
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption text-ink-3">
              {withTime ? `${teacherFirstName} gets it with a link to this moment.` : `Only ${teacherFirstName} sees it until they share the answer with the class.`}
            </span>
            <Button size="sm" variant="primary" iconLeft={<Send />} loading={busy} onClick={send}>
              Send question
            </Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
