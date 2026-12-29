/**
 * Applies pending migrations from ./drizzle to DATABASE_URL (postgres or PGlite) and, on a new database, switches on the
 * free features. `npm run db:migrate`
 */
import { closeDb, getDb, getDbKind, migrateDb } from '@/lib/db';
import { EnvError } from '@/lib/env';
import { switchOnStarterPack } from '@/lib/features/launch';

async function main(): Promise<void> {
  await migrateDb();
  console.log(`Migrations applied (${getDbKind()}).`);
  const on = await switchOnStarterPack(getDb());
  if (on) console.log(`New database: switched on the ${on} free features. AI features stay off (Admin → Features).`);
  await closeDb();
}

main().catch((error: unknown) => {
  console.error(error instanceof EnvError ? error.message : error);
  process.exit(1);
});
