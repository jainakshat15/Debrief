/** Applies pending migrations from ./drizzle to DATABASE_URL (postgres or PGlite). `npm run db:migrate` */
import { closeDb, getDbKind, migrateDb } from '@/lib/db';
import { EnvError } from '@/lib/env';

async function main(): Promise<void> {
  await migrateDb();
  console.log(`Migrations applied (${getDbKind()}).`);
  await closeDb();
}

main().catch((error: unknown) => {
  console.error(error instanceof EnvError ? error.message : error);
  process.exit(1);
});
