'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Avatar, Badge, Card, CardBody, CardHeader, Skeleton, Stack, Stepper } from '@/components/ui';
import { fmtClock } from '../format';

export type LiveStage = 'scheduled' | 'joining' | 'waiting_room' | 'recording' | 'processing' | 'review';

/** Re-renders the server component every `ms` while something is in progress. */
export function AutoRefresh({ ms = 5000, enabled = true }: { ms?: number; enabled?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => router.refresh(), ms);
    return () => window.clearInterval(id);
  }, [router, ms, enabled]);
  return null;
}

const STAGE_INDEX: Record<LiveStage, number> = {
  scheduled: 0,
  joining: 0,
  waiting_room: 0,
  recording: 1,
  processing: 2,
  review: 3,
};

/**
 * The "class in progress" card (prototype: live card): steps Bot joining → Recording → Processing → Your review
 * (Uploading → Transcribing → Processing → Your review for uploads) with what is happening now.
 */
export function LiveStatusCard({
  stage,
  upload,
  botName,
  platform,
  elapsedSec,
  filename,
  speakers = [],
}: {
  stage: LiveStage;
  upload: boolean;
  botName: string | null;
  platform: string | null;
  /** Seconds since recording started (computed on the server). */
  elapsedSec: number | null;
  filename: string | null;
  speakers?: string[];
}) {
  const steps = (upload
    ? ['Uploading', 'Transcribing', 'Processing', 'Your review']
    : ['Bot joining', 'Recording', 'Processing', 'Your review']
  ).map((label, i) => ({ id: String(i), label }));
  const bot = botName ?? 'The recording bot';
  return (
    <Card>
      <CardHeader
        title={upload ? (filename ?? 'Uploaded recording') : 'Class in progress'}
        description="When processing finishes, you'll review the class and choose what to share. Nothing is created or shared before that."
      />
      <CardBody>
        <Stack gap="md">
          <Stepper steps={steps} current={upload && stage === 'processing' ? 1 : STAGE_INDEX[stage]} label="Recording progress" />
          {(stage === 'joining' || stage === 'scheduled') && (
            <p className="text-body text-ink-2">
              {bot} is asking to join{platform ? <> <b>{platform}</b></> : ' the meeting'}. Admit it from the waiting
              room if your class has one.
            </p>
          )}
          {stage === 'waiting_room' && (
            <p className="text-body text-ink-2">
              {bot} is in the waiting room. <b>Let it in</b> so it can record the class.
            </p>
          )}
          {stage === 'recording' && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Badge tone="danger" dot="pulse">
                Recording{elapsedSec !== null ? ` ${fmtClock(elapsedSec)}` : ''}
              </Badge>
              {speakers.length > 0 && (
                <div className="flex -space-x-2">
                  {speakers.slice(0, 6).map((s) => (
                    <Avatar key={s} name={s} size="sm" />
                  ))}
                </div>
              )}
            </div>
          )}
          {stage === 'processing' && (
            <div className="grid gap-2" role="status">
              <p className="text-body text-ink-2">
                {upload ? 'Transcribing the recording and finding who spoke…' : 'Transcribing, matching speakers to students and taking attendance…'}
              </p>
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          )}
        </Stack>
      </CardBody>
    </Card>
  );
}
