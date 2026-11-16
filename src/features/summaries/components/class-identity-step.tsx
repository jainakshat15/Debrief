'use client';

import { Check, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Chip } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { SubjectChapterPicker, TopicPicker, type SubjectChapterValue } from '@/features/syllabus/client';
import { updateClassIdentityAction } from '../actions';
import type { TeacherSummaryData } from '../server/service';

/**
 * Quick review step 1 "Who and what was this class?" (prototype `pcHier`): the batches the class was for and its
 * subject, chapter and planned topics, filled in from the class. Changing the syllabus place saves it on the class
 * (scheduling's `updateClass`) so the topic step links to the right chapter. Batches are fixed once a class is
 * scheduled, so they are shown, not edited.
 */
export function ClassIdentityStep({ data }: { data: TeacherSummaryData }) {
  const router = useRouter();
  const { identity } = data;
  const [value, setValue] = useState<SubjectChapterValue>({ subjectId: identity.subjectId, chapterId: identity.chapterId });
  const [topicIds, setTopicIds] = useState<string[]>(identity.topicIds);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ subjectId?: string; chapterId?: string; topicIds?: string }>({});
  const picker = identity.picker;
  const subject = picker?.subjects.find((s) => s.id === value.subjectId);
  const chapter = subject?.chapters.find((c) => c.id === value.chapterId);
  const dirty =
    value.subjectId !== identity.subjectId ||
    value.chapterId !== identity.chapterId ||
    topicIds.join() !== identity.topicIds.join();
  const preferred = [...new Set(data.cls.batchIds.flatMap((b) => picker?.batchSubjects[b] ?? []))];

  const save = async () => {
    setBusy(true);
    const res = await updateClassIdentityAction({ classId: data.cls.id, ...value, topicIds: value.chapterId ? topicIds : [] });
    setBusy(false);
    if (!res.ok) {
      const fe = res.error.fieldErrors;
      setErrors({ subjectId: fe?.subjectId?.[0], chapterId: fe?.chapterId?.[0], topicIds: fe?.topicIds?.[0] });
      toast.error(res.error.message);
      return;
    }
    setErrors({});
    toast.success('Class details saved');
    router.refresh();
  };

  return (
    <div className="grid gap-4" data-testid="class-identity">
      <div className="grid gap-2">
        <span className="text-small font-semibold text-ink">For which batch?</span>
        {data.batches.length ? (
          <div className="flex flex-wrap gap-1.5">
            {data.batches.map((b) => (
              <Chip key={b.id} selected icon={<Check aria-hidden />}>
                {b.name}
              </Chip>
            ))}
          </div>
        ) : (
          <p className="flex items-center gap-2 text-small text-ink-3">
            <Users aria-hidden className="size-4" />
            This class has no batch, so no students will see what you share.
          </p>
        )}
      </div>
      {picker ? (
        picker.subjects.length ? (
          <>
            <SubjectChapterPicker
              subjects={picker.subjects}
              value={value}
              preferredSubjectIds={preferred}
              errors={errors}
              onValueChange={(v) => {
                setValue(v);
                if (v.chapterId !== value.chapterId) setTopicIds([]);
              }}
            />
            {chapter && (
              <TopicPicker
                topics={chapter.topics}
                value={topicIds}
                onValueChange={setTopicIds}
                label="Topics this class covered"
                hint="Helps the AI split the recording and link topics to the syllabus."
                error={errors.topicIds}
              />
            )}
            {dirty && (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" loading={busy} onClick={() => void save()}>
                  Save class details
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setValue({ subjectId: identity.subjectId, chapterId: identity.chapterId });
                    setTopicIds(identity.topicIds);
                    setErrors({});
                  }}
                >
                  Undo
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="text-small text-ink-3">Your syllabus is empty. Add subjects on the Syllabus page to link classes to topics.</p>
        )
      ) : null}
    </div>
  );
}
