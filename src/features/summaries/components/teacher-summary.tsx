'use client';

import { History, MoreHorizontal, RefreshCw, RotateCcw, Send, Settings2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Spinner,
  WhatsAppButton,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { fmtClock, platformLabel } from '@/features/recording/ui';
import { getVersionAction, publishSummaryAction, regenerateAction, restoreVersionAction, unpublishSummaryAction } from '../actions';
import type { TeacherSummaryData } from '../server/service';
import { QuickReview } from './quick-review';
import { SummaryWorkspace } from './summary-workspace';
 
import type { CommentThreads } from '@/features/class_qa/ui';

const REASON: Record<string, string> = {
  generated: 'Written by AI',
  regenerated: 'Before AI rewrote it',
  edited: 'Before your edits',
  restored: 'Before a restore',
};

function PublishDialog({ data }: { data: TeacherSummaryData }) {
  const router = useRouter();
  const all = data.cls.batchIds;
  const current = data.summary?.audienceBatchIds.length ? data.summary.audienceBatchIds : all;
  const [picked, setPicked] = useState<string[]>(current);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const label =
    data.batches.length === 1 && data.batches[0] ? `Share with ${data.batches[0].name}` : 'Share with students';
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="primary" iconLeft={<Send />} onClick={() => setOpen(true)}>
        {data.summary?.publishedAt ? 'Change who sees it' : label}
      </Button>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Share the summary</DialogTitle>
          <DialogDescription>Students in these batches see the summary, topic timeline and key moments. They get a notification.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 px-6 py-2 max-sm:px-4">
          {data.batches.length === 0 && <p className="text-small text-ink-3">This class has no batch yet, so nobody can see it.</p>}
          {data.batches.map((b) => (
            <Checkbox
              key={b.id}
              label={b.name}
              checked={picked.includes(b.id)}
              onCheckedChange={(v) => setPicked((p) => (v === true ? [...p, b.id] : p.filter((x) => x !== b.id)))}
            />
          ))}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            loading={busy}
            disabled={data.batches.length > 0 && picked.length === 0}
            onClick={async () => {
              setBusy(true);
              const res = await publishSummaryAction({ classId: data.cls.id, batchIds: picked });
              setBusy(false);
              if (!res.ok) return void toast.error(res.error.message);
              toast.success('Summary shared with students');
              setOpen(false);
              router.refresh();
            }}
          >
            Share summary
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VersionHistory({ data, timeZone, open, onOpenChange }: { data: TeacherSummaryData; timeZone: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const router = useRouter();
  const [preview, setPreview] = useState<{ id: string; tldr: string | null; topics: string[] } | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const fmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone });
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" size="md">
        <SheetHeader>
          <SheetTitle>Version history</SheetTitle>
          <SheetDescription>Earlier versions are kept when the AI rewrites the summary or you edit it.</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <ul className="grid gap-2">
            <li className="rounded-md border border-accent bg-accent-soft p-3 text-small">
              <b>Version {data.summary?.version ?? 1}</b> · current
            </li>
            {data.versions.map((v) => (
              <li key={v.id} className="grid gap-2 rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-small">
                  <span>
                    <b>Version {v.version}</b> · {REASON[v.reason] ?? v.reason} · {fmt.format(new Date(v.createdAt))}
                  </span>
                  <span className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={loading === v.id}
                      onClick={async () => {
                        setLoading(v.id);
                        const res = await getVersionAction({ classId: data.cls.id, versionId: v.id });
                        setLoading(null);
                        if (!res.ok) return void toast.error(res.error.message);
                        setPreview({ id: v.id, tldr: res.data.snapshot.tldr, topics: res.data.snapshot.topics.map((t) => `${fmtClock(t.startSec)} ${t.title}`) });
                      }}
                    >
                      Preview
                    </Button>
                    <ConfirmDialog
                      trigger={
                        <Button size="sm" iconLeft={<RotateCcw />}>
                          Restore
                        </Button>
                      }
                      title={`Restore version ${v.version}?`}
                      description="The current summary is kept as a version, so you can switch back."
                      confirmLabel="Restore version"
                      onConfirm={async () => {
                        const res = await restoreVersionAction({ classId: data.cls.id, versionId: v.id });
                        if (!res.ok) throw new Error(res.error.message);
                        toast.success(`Version ${v.version} restored`);
                        router.refresh();
                      }}
                    />
                  </span>
                </div>
                {preview?.id === v.id && (
                  <div className="grid gap-1 rounded-sm bg-surface-2 p-2 text-small text-ink-2">
                    {preview.tldr && <p>{preview.tldr}</p>}
                    <ul className="ms-4 list-disc">
                      {preview.topics.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
            {data.versions.length === 0 && <li className="text-small text-ink-3">No earlier versions yet.</li>}
          </ul>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** Teacher Summary tab once a summary exists: share bar, versions, edit/regenerate, and "Review again". */
export function TeacherSummary({
  data,
  timeZone,
  comments = null,
}: {
  data: TeacherSummaryData;
  timeZone: string;
  comments?: { threads: CommentThreads } | null;
}) {
  const router = useRouter();
  const [reviewing, setReviewing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const s = data.summary;
  if (reviewing) {
    return (
      <div className="grid gap-4">
        <Card variant="soft">
          <CardBody>
            <p className="text-small text-ink-2">
              This class is already reviewed. You’re viewing its review form; writing it again rewrites the topics and summaries. The current version is kept in the history.
            </p>
          </CardBody>
        </Card>
        <QuickReview data={data} onCancel={() => setReviewing(false)} />
      </div>
    );
  }
  const published = !!s?.publishedAt;
  const audience = s?.audienceBatchIds.length ? data.batches.filter((b) => s.audienceBatchIds.includes(b.id)) : data.batches;
  const recording = data.recording
    ? {
        segments: data.recording.segments,
        src: data.recording.playback.src,
        mimeType: data.recording.playback.mimeType,
        durationSec: data.recording.durationSec,
        stageLabel: data.recording.source === 'upload' ? 'Uploaded recording' : `${platformLabel(data.cls.meetingPlatform) ?? 'Meeting'} · ${data.recording.source === 'bot' ? 'recorded by bot' : 'class recorder'}`,
        lanes: data.recording.lanes,
      }
    : null;
  const top = (
    <Card>
      <CardBody>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-small">
            {s?.status === 'generating' ? (
              <Badge tone="info" icon={<Spinner className="size-3" />}>
                Rewriting…
              </Badge>
            ) : published ? (
              <Badge tone="success">Shared with {audience.map((b) => b.name).join(', ') || 'students'}</Badge>
            ) : (
              <Badge tone="warning">Not shared yet · only you can see it</Badge>
            )}
            {s?.error && <span className="text-danger">{s.error}</span>}
            <span className="text-ink-3">Version {s?.version ?? 1}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {published && data.batches.length > 0 && data.features.studentPortal && (
              <WhatsAppButton
                title={data.cls.title}
                note={s?.tldr}
                path={`/learn/classes/${data.cls.id}?tab=summary`}
              />
            )}
            {published && (
              <ConfirmDialog
                trigger={<Button>Stop sharing</Button>}
                title="Stop sharing the summary?"
                description="Students no longer see the summary and recording of this class. You can share it again any time."
                confirmLabel="Stop sharing"
                onConfirm={async () => {
                  const res = await unpublishSummaryAction({ classId: data.cls.id });
                  if (!res.ok) throw new Error(res.error.message);
                  toast.success('Summary hidden from students');
                  router.refresh();
                }}
              />
            )}
            <PublishDialog data={data} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label="More summary actions" icon={<MoreHorizontal />} variant="secondary" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem icon={<History />} onSelect={() => setHistoryOpen(true)}>
                  Version history
                </DropdownMenuItem>
                <DropdownMenuItem icon={<Settings2 />} onSelect={() => setReviewing(true)}>
                  Review again
                </DropdownMenuItem>
                <DropdownMenuItem
                  icon={<RefreshCw />}
                  onSelect={async () => {
                    const res = await regenerateAction({ classId: data.cls.id, section: 'all' });
                    if (!res.ok) return void toast.error(res.error.message);
                    toast.info('Rewriting the whole summary…');
                    router.refresh();
                  }}
                >
                  Rewrite everything
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardBody>
    </Card>
  );
  return (
    <>
      <SummaryWorkspace
        classId={data.cls.id}
        teacher
        tldr={s?.tldr ?? null}
        followUps={s?.followUps ?? []}
        topics={data.topics}
        moments={data.moments}
        // Action items have their own tab (Action items), as in the prototype.
        todos={[]}
        questions={data.questions}
        recording={recording}
        comments={comments}
        generatingSection={s?.status === 'generating' ? s.generatingSection : null}
        top={top}
      />
      <VersionHistory open={historyOpen} onOpenChange={setHistoryOpen} data={data} timeZone={timeZone} />
    </>
  );
}
