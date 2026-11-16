/**
 * Loads every server entry point the way the worker, cron route and scripts do (Node with the `react-server`
 * condition, outside Next.js). Fails if any of them pulls in a React client component, which crashes there.
 * Run by `npm run check`.
 */
async function main(): Promise<void> {
  const entries: [string, () => Promise<unknown>][] = [
    ['features/jobs', () => import('@/features/jobs')],
    ['features/seeds', () => import('@/features/seeds')],
    ['features/assistant-tools', () => import('@/features/assistant-tools')],
    ['features/platform-hooks', () => import('@/features/platform-hooks')],
  ];
  for (const [name, load] of entries) {
    await load();
    console.log(`ok  ${name}`);
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error('A server entry point failed to load (a React component is probably imported from an index.ts):');
    console.error(error);
    process.exit(1);
  },
);
