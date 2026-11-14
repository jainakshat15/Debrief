import 'server-only';
import { redirect } from 'next/navigation';
import { loadAiTiers } from '@/lib/ai/tiers';
import { getOptionalViewer, getTeacherContext, teachingWorkspaces } from '@/lib/context';
import { getBatchSummary } from '../../server/batches';
import { loadFeaturePicker, loadTeacherAccount } from '../../server/account';
import { getOrCreateLinkInvite } from '../../server/invites';
import { OnboardingWizard, STEPS } from './onboarding-wizard';

/** Server part of /teach/onboarding: loads the saved answers and resumes at the furthest step. */
export async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const viewer = await getOptionalViewer();
  if (!viewer) redirect('/sign-in?next=%2Fteach%2Fonboarding');
  const account = await loadTeacherAccount(viewer.userId);
  const redo = sp.redo === '1';
  if (account.onboarded && !redo) redirect('/teach');

  const teaches = teachingWorkspaces(viewer).length > 0;
  const ctx = teaches ? await getTeacherContext() : null;
  const [picker, tiers] = await Promise.all([
    ctx ? loadFeaturePicker(viewer.userId, ctx.orgId) : Promise.resolve(null),
    loadAiTiers(),
  ]);
  let batch: {
    batchId: string;
    name: string;
    link: { url: string; code: string; expiresAt: string };
  } | null = null;
  if (ctx && account.draft.batchCreated) {
    try {
      const summary = await getBatchSummary(ctx, account.draft.batchCreated);
      const link = await getOrCreateLinkInvite(ctx, summary.id);
      batch = {
        batchId: summary.id,
        name: summary.name,
        link: { url: link.url, code: link.code, expiresAt: link.expiresAt.toISOString() },
      };
    } catch {
      batch = null;
    }
  }
  const capTier = ctx?.org.aiMaxTier ? tiers.find((t) => t.key === ctx.org.aiMaxTier) : undefined;
  const requested = typeof sp.step === 'string' ? Number.parseInt(sp.step, 10) : Number.NaN;
  const maxStep = redo ? STEPS.length - 1 : account.isTeacher ? account.draft.step : 0;
  const startStep =
    Number.isInteger(requested) && requested >= 0 && requested <= maxStep ? requested : redo ? 0 : maxStep;

  return (
    <OnboardingWizard
      startStep={startStep}
      maxStep={maxStep}
      redo={redo}
      firstName={account.name.split(/\s+/)[0] ?? ''}
      profile={{
        name: account.name,
        title: account.title ?? '',
        subjects: account.subjects,
        exams: account.exams,
        institutionKind: account.institutionKind ?? '',
        timeZone: account.timeZone,
      }}
      picker={picker}
      tiers={tiers.map((t) => ({ key: t.key, label: t.label, description: t.description, rank: t.rank }))}
      aiTier={account.aiTier}
      cap={capTier ? { label: capTier.label, rank: capTier.rank } : null}
      batch={batch}
    />
  );
}
