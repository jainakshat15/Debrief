'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen, Check, LogOut, Sparkles, Users } from 'lucide-react';
import { OnboardingLayout } from '@/components/shell';
import {
  Alert,
  Button,
  Callout,
  Badge,
  Card,
  CardBody,
  CardHeader,
  Field,
  FileDropzone,
  Input,
  Link,
  TagInput,
  Textarea,
  type DropzoneFile,
} from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useAction } from '@/lib/actions/use-action';
import { aiHelpersOn, FEATURE_CATALOG } from '@/lib/features/catalog';
import type { FeatureKey } from '@/lib/features/keys';
import {
  completeOnboardingAction,
  onboardingBatchAction,
  saveAiTierAction,
  saveFeaturesAction,
  skipOnboardingStepAction,
} from '../../actions/account';
import type { FeaturePickerData } from '../../server/account';
import { ImportReport } from '../batches/import-report';
import { InviteLinkCard, type LinkInfo } from '../batches/invite-link-card';
import { readCsvFile, validateEmailTag } from '../batches/add-students-card';
import { AiTierPicker, type TierOption } from '../features/ai-tier-picker';
import { FeaturePicker, PriceSummary, pricingOf, starterPackOf, usePickerState } from '../features/feature-picker';
import { priceFor, SHOW_PRICES } from '@/lib/billing/pricing';
import { formatINR } from '@/lib/money';
import { ProfileForm, type ProfileValues } from '../profile/profile-form';

export const STEPS = [
  { id: 'profile', label: 'About you', description: 'Name, subjects, time zone' },
  { id: 'features', label: 'Choose your features', description: 'Start with the free pack' },
  { id: 'ai', label: 'AI quality', description: 'Pick a model tier' },
  { id: 'batch', label: 'First batch', description: 'Invite your students' },
  { id: 'syllabus', label: 'Finish', description: 'Syllabus and wrap-up' },
];

export interface OnboardingWizardProps {
  startStep: number;
  maxStep: number;
  redo: boolean;
  profile: ProfileValues;
  firstName: string;
  picker: FeaturePickerData | null;
  tiers: TierOption[];
  aiTier: string;
  cap: { label: string; rank: number } | null;
  batch: { batchId: string; name: string; link: LinkInfo } | null;
}

export function OnboardingWizard(props: OnboardingWizardProps) {
  const router = useRouter();
  const [aiOn, setAiOn] = useState(() => aiHelpersOn(new Set(props.picker?.selection ?? [])));
  const [step, setStep] = useState(() => {
    const start = Math.min(props.startStep, STEPS.length - 1);
    // Resuming after "features": there is no AI quality to choose without an AI feature.
    return start === 2 && !aiOn ? 3 : start;
  });
  const [profilePending, setProfilePending] = useState(false);
  const steps = aiOn ? STEPS : STEPS.filter((s) => s.id !== 'ai');
  const go = (n: number) => {
    setStep(n);
    window.scrollTo({ top: 0 });
  };

  const titles = [
    props.redo
      ? 'Tell us about you'
      : props.firstName
        ? `Hi ${props.firstName}, let’s set up your teaching space`
        : 'Let’s set up your teaching space',
    'Choose your features',
    'How good should the AI be?',
    'Create your first batch',
    'You’re almost done',
  ];
  const descriptions = [
    'About five minutes. Debrief uses your answers to label your classes. You can change everything later.',
    'The free starter pack is ready to go. Turn off anything you don’t need; you can change it later.',
    'AI writes your class summaries, notes and quizzes. Better models write better content and cost more to run.',
    'A batch is any group of students you teach together. Invite them now or later.',
    'Here’s what you set up. You can change any of it in Settings.',
  ];

  const topRight = (
    <div className="flex items-center gap-2">
      {props.redo && (
        <Button asChild variant="ghost" size="sm">
          <Link href="/teach/settings" variant="plain">
            Cancel and keep my setup
          </Link>
        </Button>
      )}
      <Button asChild variant="ghost" size="sm" iconLeft={<LogOut />}>
        <Link href="/sign-out" variant="plain">
          Sign out
        </Link>
      </Button>
    </div>
  );

  let body: React.ReactNode;
  if (step === 0) {
    body = (
      <ProfileForm
        id="onboarding-profile"
        initial={props.profile}
        onboarding
        onPendingChange={setProfilePending}
        onSaved={() => {
          router.refresh();
          go(1);
        }}
      />
    );
  } else if (step === 1) {
    body = props.picker ? (
      <FeaturesStep
        picker={props.picker}
        onDone={(selection) => {
          const ai = aiHelpersOn(new Set(selection));
          setAiOn(ai);
          // Without an AI feature there is no AI quality to choose.
          go(ai ? 2 : 3);
        }}
        onBack={() => go(0)}
      />
    ) : (
      <Alert tone="info" title="Loading your options…">
        Saving your profile. If this stays here, go back and continue again.
      </Alert>
    );
  } else if (step === 2) {
    body = (
      <AiStep
        tiers={props.tiers}
        initial={props.aiTier}
        cap={props.cap}
        onBack={() => go(1)}
        onDone={() => go(3)}
      />
    );
  } else if (step === 3) {
    body = <BatchStep existing={props.batch} onBack={() => go(aiOn ? 2 : 1)} onDone={() => go(4)} />;
  } else {
    body = <FinishStep picker={props.picker} batch={props.batch} onBack={() => go(3)} />;
  }

  return (
    <OnboardingLayout
      steps={steps}
      current={steps.findIndex((s) => s.id === STEPS[step]?.id)}
      title={titles[step] ?? ''}
      description={descriptions[step]}
      topRight={topRight}
      homeHref="/teach/onboarding"
      actions={
        step === 0 ? (
          <Button
            type="submit"
            form="onboarding-profile"
            variant="primary"
            iconRight={<ArrowRight />}
            loading={profilePending}
          >
            Continue
          </Button>
        ) : undefined
      }
    >
      {body}
    </OnboardingLayout>
  );
}

// ---------------------------------------------------------------- step 2: features

function FeaturesStep({
  picker,
  onDone,
  onBack,
}: {
  picker: FeaturePickerData;
  onDone: (selection: readonly FeatureKey[]) => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const pack = starterPackOf(picker);
  const { state, toggle, select } = usePickerState(picker, pack);
  const packOnly = state.selection.length === pack.length && pack.every((k) => state.selection.includes(k));
  const save = useAction(saveFeaturesAction, {
    onSuccess: () => {
      router.refresh();
      onDone(state.selection);
    },
  });
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="grid gap-6">
        {pack.length > 0 && (
          <Card data-testid="starter-pack">
            <CardHeader
              titleAs="h2"
              title="Free starter pack"
              description={`${pack.length} features, ready to use. More are coming soon.`}
              actions={
                packOnly ? (
                  <Badge tone="success" icon={<Check aria-hidden />}>
                    Selected
                  </Badge>
                ) : (
                  <Button size="sm" onClick={() => select(pack)}>
                    Use only the free pack
                  </Button>
                )
              }
            />
            <CardBody>
              <ul className="grid gap-x-4 gap-y-1.5 text-small text-ink-2 sm:grid-cols-2">
                {pack.map((k) => (
                  <li key={k} className="flex items-center gap-2">
                    <Check aria-hidden className="size-4 shrink-0 text-success" />
                    {FEATURE_CATALOG[k].name}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        )}
        <FeaturePicker data={picker} state={state} onToggle={toggle} disabled={save.isPending} />
      </div>
      <aside className="min-w-0">
        <PriceSummary data={picker} selection={state.selection} />
      </aside>
      <div className="lg:col-span-2">
        <StepActions
          onBack={onBack}
          skip={
            SHOW_PRICES && (
              <span className="text-small text-ink-2 tabular lg:hidden" data-testid="mobile-total">
                <strong className="text-ink">
                  {formatINR(priceFor(state.selection, pricingOf(picker)).totalPaise)}
                </strong>
                /month
              </span>
            )
          }
          primary={
            <Button
              variant="primary"
              iconRight={<ArrowRight />}
              loading={save.isPending}
              onClick={() => save.execute({ features: state.selection, onboarding: true })}
            >
              {state.selection.length
                ? `Continue with ${state.selection.length} feature${state.selection.length === 1 ? '' : 's'}`
                : 'Continue without features'}
            </Button>
          }
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- step 3: AI tier

function AiStep({
  tiers,
  initial,
  cap,
  onBack,
  onDone,
}: {
  tiers: TierOption[];
  initial: string;
  cap: { label: string; rank: number } | null;
  onBack: () => void;
  onDone: () => void;
}) {
  const [tier, setTier] = useState(initial);
  const save = useAction(saveAiTierAction, {
    onSuccess: () => {
      onDone();
    },
  });
  return (
    <div className="grid gap-6">
      <AiTierPicker tiers={tiers} value={tier} onChange={setTier} capLabel={cap?.label} capRank={cap?.rank} />
      <p className="text-small text-ink-3">
        <Sparkles aria-hidden className="mr-1 inline size-4" />
        You can switch tiers any time in Settings → AI quality. Content you already made stays as it is.
      </p>
      <StepActions
        onBack={onBack}
        primary={
          <Button
            variant="primary"
            iconRight={<ArrowRight />}
            loading={save.isPending}
            onClick={() => save.execute({ tier, onboarding: true })}
          >
            Continue
          </Button>
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------- step 4: first batch

function BatchStep({
  existing,
  onBack,
  onDone,
}: {
  existing: OnboardingWizardProps['batch'];
  onBack: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [emails, setEmails] = useState<string[]>([]);
  const [files, setFiles] = useState<DropzoneFile[]>([]);
  const [pasted, setPasted] = useState('');
  const [created, setCreated] = useState<{
    batchId: string;
    name: string;
    link: LinkInfo;
    invited: number;
    errors: { line: number; raw: string; message: string }[];
    duplicates: { line: number; raw: string; message: string }[];
  } | null>(null);
  const create = useAction(onboardingBatchAction, {
    onSuccess: (data, input) => {
      setCreated({
        batchId: data.batchId,
        name: input instanceof FormData ? '' : input.name,
        link: data.link,
        invited: data.invited,
        errors: data.errors,
        duplicates: data.duplicates,
      });
      router.refresh();
    },
  });
  const skip = useAction(skipOnboardingStepAction, { onSuccess: onDone });
  const shown = created ?? (existing ? { ...existing, invited: 0, errors: [], duplicates: [] } : null);

  if (shown) {
    return (
      <div className="grid gap-5">
        <Alert tone="success" title={`${shown.name || 'Your batch'} is ready`}>
          {shown.invited > 0 ? `We emailed ${shown.invited} invite${shown.invited === 1 ? '' : 's'}. ` : ''}
          Share the link below with your students. They sign in (or create an account) and join straight away.
        </Alert>
        {(shown.errors.length > 0 || shown.duplicates.length > 0) && (
          <ImportReport
            report={{
              invited: [],
              added: [],
              alreadyJoined: [],
              errors: shown.errors,
              duplicates: shown.duplicates,
            }}
          />
        )}
        <InviteLinkCard batchId={shown.batchId} batchName={shown.name || 'this batch'} initial={shown.link} />
        <StepActions
          onBack={onBack}
          primary={
            <Button variant="primary" iconRight={<ArrowRight />} onClick={onDone}>
              Continue
            </Button>
          }
        />
      </div>
    );
  }

  const nameError = create.fieldErrors?.name?.[0];
  return (
    <div className="grid gap-5">
      <Card>
        <CardBody className="grid gap-5">
          <Field
            label="Batch name"
            required
            error={nameError}
            hint="e.g. DSA Batch 8, Grade 10-A, JEE 2027 · Batch A"
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. DSA Batch 8" />
          </Field>
          <Field
            label="Invite students by email"
            optional
            hint="Type or paste emails, separated by commas or new lines."
          >
            <TagInput
              value={emails}
              onValueChange={setEmails}
              validate={validateEmailTag}
              maxTags={200}
              placeholder="aarav@example.com"
            />
          </Field>
          <div className="grid gap-2">
            <p className="text-small font-semibold text-ink">Or import a CSV</p>
            <FileDropzone
              files={files}
              onFilesChange={setFiles}
              accept=".csv,text/csv,text/plain"
              maxFiles={1}
              maxSize={500_000}
              title="Drop a CSV file here"
              description="Columns: name, email. Everyone gets an email invite."
            />
            <Textarea
              aria-label="Or paste the list"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              minRows={2}
              placeholder={'Or paste: Aarav Patel, aarav@example.com'}
            />
          </div>
        </CardBody>
      </Card>
      <StepActions
        onBack={onBack}
        skip={
          <Button variant="ghost" loading={skip.isPending} onClick={() => skip.execute({ step: 3 })}>
            Skip for now
          </Button>
        }
        primary={
          <Button
            variant="primary"
            iconLeft={<Users />}
            loading={create.isPending}
            onClick={async () => {
              if (!name.trim()) {
                toast.error('Give the batch a name');
                return;
              }
              let csv = pasted;
              const file = files[0]?.file;
              if (file) {
                try {
                  csv = `${await readCsvFile(file)}\n${pasted}`;
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : 'Couldn’t read the file');
                  return;
                }
              }
              await create.execute({ name, emails, csv });
            }}
          >
            {emails.length || files.length || pasted.trim()
              ? 'Create batch and send invites'
              : 'Create batch'}
          </Button>
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------- step 5: finish

function FinishStep({
  picker,
  batch,
  onBack,
}: {
  picker: FeaturePickerData | null;
  batch: OnboardingWizardProps['batch'];
  onBack: () => void;
}) {
  const router = useRouter();
  const [target, setTarget] = useState('/teach');
  const finish = useAction(completeOnboardingAction, {
    onSuccess: () => {
      toast.success('You’re all set. Welcome to Debrief!');
      router.replace(target);
      router.refresh();
    },
  });
  const effective = picker?.selection ?? [];
  const syllabusOn = effective.includes('syllabus');
  return (
    <div className="grid gap-5">
      <Card>
        <CardBody className="grid gap-3">
          <SummaryRow done label="Profile saved" />
          <SummaryRow
            done={effective.length > 0}
            label={
              effective.length
                ? `${effective.length} features on: ${effective
                    .map((k) => FEATURE_CATALOG[k].name)
                    .slice(0, 4)
                    .join(', ')}${effective.length > 4 ? '…' : ''}`
                : 'No features yet (turn them on in Settings)'
            }
          />
          <SummaryRow
            done={Boolean(batch)}
            label={batch ? `First batch: ${batch.name}` : 'No batch yet (create one from Batches)'}
          />
        </CardBody>
      </Card>
      {syllabusOn ? (
        <Callout tone="tip" icon={<BookOpen />} title="Next: map out your syllabus">
          Debrief links every class to a chapter. Add subjects, chapters and topics{aiHelpersOn(new Set(effective)) ? ' (or let AI draft them)' : ''} on the Syllabus page.
        </Callout>
      ) : null}
      <StepActions
        onBack={onBack}
        skip={
          syllabusOn ? (
            <Button
              variant="secondary"
              loading={finish.isPending && target === '/teach/syllabus'}
              onClick={() => {
                setTarget('/teach/syllabus');
                void finish.execute(undefined);
              }}
            >
              Finish and set up my syllabus
            </Button>
          ) : undefined
        }
        primary={
          <Button
            variant="primary"
            iconLeft={<Check />}
            loading={finish.isPending && target === '/teach'}
            onClick={() => {
              setTarget('/teach');
              void finish.execute(undefined);
            }}
          >
            Finish setup
          </Button>
        }
      />
    </div>
  );
}

function SummaryRow({ done, label }: { done: boolean; label: string }) {
  return (
    <p className="flex items-start gap-2 text-small">
      <span
        aria-hidden
        className={
          done
            ? 'mt-0.5 grid size-5 place-items-center rounded-full bg-success-soft text-success'
            : 'mt-0.5 size-5 rounded-full border border-line-strong'
        }
      >
        {done && <Check className="size-3.5" />}
      </span>
      <span className={done ? 'text-ink' : 'text-ink-3'}>
        <span className="sr-only">{done ? 'Done: ' : 'Not yet: '}</span>
        {label}
      </span>
    </p>
  );
}

function StepActions({
  onBack,
  primary,
  skip,
}: {
  onBack: () => void;
  primary: React.ReactNode;
  skip?: React.ReactNode;
}) {
  return (
    <div
      data-sticky-footer=""
      className="flex flex-wrap items-center gap-2 border-t border-line pt-4 max-sm:sticky max-sm:bottom-0 max-sm:z-(--z-sticky) max-sm:-mx-(--gutter) max-sm:bg-surface max-sm:px-(--gutter) max-sm:pb-[calc(12px+env(safe-area-inset-bottom,0px))] max-sm:pt-3">
      <Button variant="secondary" iconLeft={<ArrowLeft />} onClick={onBack}>
        Back
      </Button>
      <span className="grow" />
      {skip}
      {primary}
    </div>
  );
}
