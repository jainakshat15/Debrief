import 'server-only';

import { assertWithinAiBudget } from '@/features/_admin';
import { setAiPreCallGuard } from '@/lib/ai';

/**
 * Wires feature-owned policies into platform hooks that `src/lib` cannot import directly.
 * Called once per process: from `src/instrumentation.ts` (app, cron route) and `src/worker/index.ts`.
 */
export function installPlatformHooks(): void {
  // Monthly AI budget hard stop (admin console → AI models → Budgets) for every AI call billed to a teacher.
  setAiPreCallGuard(async (opts) => {
    if (opts.feature === 'platform') return;
    const teacherId = opts.caller.teacherId ?? opts.caller.userId;
    if (teacherId) await assertWithinAiBudget(teacherId);
  });
}
