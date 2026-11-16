'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Chip,
  Field,
  Fieldset,
  InfoTip,
  Select,
  Textarea,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { saveAiContextAction } from '../../actions/account';
import { AI_EMPHASIS, AI_LANGUAGES, AI_TONES, TEACHING_STYLES } from '../../schemas';
import type { AiContextLayers } from '../../server/ai-context';

type Tone = (typeof AI_TONES)[number];

function isTone(v: string): v is Tone {
  return (AI_TONES as readonly string[]).includes(v);
}

function clip(text: string, n = 140): string {
  return text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text;
}

/**
 * Settings → AI context: the layers the AI reads before it writes for your classes (institution brief, notes for
 * all teachers, your context), plus your teaching style, what to emphasise, tone and language.
 */
export function AiContextSettings({ initial }: { initial: AiContextLayers }) {
  const router = useRouter();
  const [context, setContext] = useState(initial.mine.context);
  const [orgNotes, setOrgNotes] = useState(initial.orgNotes ?? '');
  const [teach, setTeach] = useState<TeachingValues>(teachingValuesOf(initial.mine));
  const save = useAction(saveAiContextAction, {
    onSuccess: () => {
      toast.success('AI context saved');
      router.refresh();
    },
  });


  const layers = [
    { title: 'Institution brief', text: initial.institutionBrief },
    { title: 'Notes for all teachers', text: initial.canEditOrgNotes ? orgNotes.trim() || null : initial.orgNotes },
    { title: 'Your context', text: context.trim() || null },
  ];

  let n = 0;
  const step = () => ++n;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save.execute({
          context,
          ...teach,
          ...(initial.canEditOrgNotes ? { orgNotes } : {}),
        });
      }}
      className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-1.5">
              Context layers
              <InfoTip label="About context layers">
                Short notes the AI reads before it finds topics and writes summaries, action items and learning
                content for your classes. Each class can add its own note too.
              </InfoTip>
            </span>
          }
          description="The AI reads every layer before it writes for your classes. Each class can add its own note when you schedule it."
        />
        <CardBody className="grid gap-5">
          {initial.institutionBrief && (
            <Layer n={step()} title="Institution brief" meta="set by Debrief for your institute">
              <p className="rounded-sm border border-line bg-surface-2 px-3 py-2 text-small whitespace-pre-line text-ink-2">
                {initial.institutionBrief}
              </p>
            </Layer>
          )}
          {(initial.canEditOrgNotes || initial.orgNotes) && (
            <Layer
              n={step()}
              title="Notes for all teachers"
              meta={
                initial.sharedWith > 0
                  ? `shared with ${initial.sharedWith} other teacher${initial.sharedWith === 1 ? '' : 's'}`
                  : 'batches, syllabus, terms'
              }
            >
              {initial.canEditOrgNotes ? (
                <Field
                  label="Notes for all teachers"
                  hideLabel
                  hint="Every teacher in this workspace gets these. Only owners and admins can change them."
                  error={save.fieldErrors?.orgNotes?.[0]}
                >
                  <Textarea
                    value={orgNotes}
                    onChange={(e) => setOrgNotes(e.target.value)}
                    minRows={3}
                    maxLength={4000}
                    placeholder="e.g. Current batches: DSA Batch 7 (Jul–Dec). Students prepare for placement interviews. Use Python in code examples."
                  />
                </Field>
              ) : (
                <p className="rounded-sm border border-line bg-surface-2 px-3 py-2 text-small whitespace-pre-line text-ink-2">
                  {initial.orgNotes}
                </p>
              )}
            </Layer>
          )}
          <Layer n={step()} title="Your context" meta="only your classes">
            <Field label="Your context" hideLabel error={save.fieldErrors?.context?.[0]}>
              <Textarea
                value={context}
                onChange={(e) => setContext(e.target.value)}
                minRows={3}
                maxLength={2000}
                placeholder="e.g. I teach the DSA track. Highlight misconceptions students voiced, and suggest one practice problem per topic."
              />
            </Field>
          </Layer>

          <TeachingFields value={teach} onChange={setTeach} />
          <div>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Save context
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="How it fits together"
          description="Layers are read in order. Later layers win when they disagree, so a class note can change your usual style for one lesson."
        />
        <CardBody>
          <ul className="grid gap-3">
            {layers.map((l) => (
              <li key={l.title} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5">
                {l.text ? (
                  <Badge tone="success" icon={<Check />}>
                    Set
                  </Badge>
                ) : (
                  <Badge tone="neutral" variant="outline">
                    Not set
                  </Badge>
                )}
                <span className="grid gap-0.5">
                  <b className="text-small text-ink">{l.title}</b>
                  <span className="text-small text-ink-3">{l.text ? clip(l.text) : 'Nothing yet.'}</span>
                </span>
              </li>
            ))}
            <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5">
              <Badge tone="neutral" variant="outline">
                Per class
              </Badge>
              <span className="grid gap-0.5">
                <b className="text-small text-ink">Class note</b>
                <span className="text-small text-ink-3">Added when you schedule or edit a class.</span>
              </span>
            </li>
          </ul>
        </CardBody>
      </Card>
    </form>
  );
}

function Layer({ n, title, meta, children }: { n: number; title: string; meta: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[auto_minmax(0,1fr)] gap-3" aria-label={title}>
      <span className="grid size-7 place-items-center rounded-full bg-surface-2 text-small font-semibold text-ink-2 tabular">
        {n}
      </span>
      <div className="grid min-w-0 gap-1.5">
        <p className="text-small text-ink-2">
          <b className="text-ink">{title}</b> · {meta}
        </p>
        {children}
      </div>
    </section>
  );
}

export interface TeachingValues {
  style: string[];
  emphasis: string[];
  tone: Tone;
  language: string;
}

export function teachingValuesOf(v: { style: string[]; emphasis: string[]; tone: string; language: string }): TeachingValues {
  return { style: v.style, emphasis: v.emphasis, tone: isTone(v.tone) ? v.tone : 'Encouraging', language: v.language };
}

/** Teaching style, what to emphasise, tone and language (Settings → AI context and onboarding). */
export function TeachingFields({ value, onChange }: { value: TeachingValues; onChange: (v: TeachingValues) => void }) {
  const toggle = (key: 'style' | 'emphasis', x: string) => {
    const list = value[key];
    onChange({ ...value, [key]: list.includes(x) ? list.filter((y) => y !== x) : [...list, x] });
  };
  const languages = (AI_LANGUAGES as readonly string[]).includes(value.language)
    ? [...AI_LANGUAGES]
    : [value.language, ...AI_LANGUAGES];
  return (
    <>
      <Fieldset legend="Your teaching style" hint="Pick any that fit how you teach.">
        <div className="flex flex-wrap gap-2">
          {TEACHING_STYLES.map((x) => (
            <Chip key={x} selected={value.style.includes(x)} onClick={() => toggle('style', x)}>
              {x}
            </Chip>
          ))}
        </div>
      </Fieldset>
      <Fieldset legend="What should the AI emphasise?">
        <div className="flex flex-wrap gap-2">
          {AI_EMPHASIS.map((x) => (
            <Chip key={x} selected={value.emphasis.includes(x)} onClick={() => toggle('emphasis', x)}>
              {x}
            </Chip>
          ))}
        </div>
      </Fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tone">
          <Select
            value={value.tone}
            onValueChange={(v) => isTone(v) && onChange({ ...value, tone: v })}
            options={AI_TONES.map((t) => ({ value: t, label: t }))}
            aria-label="Tone"
          />
        </Field>
        <Field label="Language">
          <Select
            value={value.language}
            onValueChange={(language) => onChange({ ...value, language })}
            options={languages.map((l) => ({ value: l, label: l }))}
            aria-label="Language"
          />
        </Field>
      </div>
    </>
  );
}
