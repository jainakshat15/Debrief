/** Runs the database tests through postgres.js, the driver production uses (see src/lib/db/test-db.ts). */
import { spawnSync } from 'node:child_process';

const { status } = spawnSync(
  process.execPath,
  ['node_modules/vitest/vitest.mjs', 'run', '-c', 'vitest.node.config.mts', ...process.argv.slice(2)],
  { stdio: 'inherit', env: { ...process.env, TEST_DB_DRIVER: 'postgres' } },
);
process.exit(status ?? 1);
