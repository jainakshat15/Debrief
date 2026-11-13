/**
 * Creates a platform admin, or promotes an existing user.
 *
 *   npm run admin:create -- --email you@example.com --name "Your Name" --password 'a-long-password'
 *   npm run admin:create -- --email existing@example.com          # promote an existing account
 */
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { closeDb, migrateDb } from '@/lib/db';
import { EnvError, getEnv } from '@/lib/env';
import { isAppError } from '@/lib/errors';
import { createUserRecord, getUsersByEmail, setPlatformRole } from '@/lib/tenancy';
import { zEmail } from '@/lib/validation';

const argsSchema = z.object({
  email: zEmail,
  name: z.string().trim().min(1).max(120).optional(),
  password: z.string().min(12, 'Use at least 12 characters for an admin password').max(128).optional(),
});

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { email: { type: 'string' }, name: { type: 'string' }, password: { type: 'string' } },
    strict: true,
  });
  const parsed = argsSchema.safeParse(values);
  if (!parsed.success) {
    console.error(parsed.error.issues.map((i) => `--${i.path.join('.')}: ${i.message}`).join('\n'));
    process.exit(2);
  }
  const { email, name, password } = parsed.data;
  if (getEnv().db.autoMigrate) await migrateDb();

  const [existing] = await getUsersByEmail([email]);
  if (existing) {
    await setPlatformRole(existing.id, 'admin');
    console.log(`Promoted ${email} to platform admin.`);
  } else {
    if (!name || !password) {
      console.error('No account with that email. Pass --name and --password to create one.');
      process.exit(2);
    }
    await createUserRecord({ name, email, password, platformRole: 'admin', emailVerified: true });
    console.log(`Created platform admin ${email}.`);
  }
  await closeDb();
}

main().catch((error: unknown) => {
  if (error instanceof EnvError) console.error(error.message);
  else if (isAppError(error)) console.error(error.message);
  else console.error(error);
  process.exit(1);
});
