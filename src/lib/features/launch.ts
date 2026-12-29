import 'server-only';
import { platformFeatures } from '@/db/schema';
import type { Db } from '@/lib/db';
import { AI_FEATURES, FEATURE_CATALOG } from './catalog';
import { FEATURE_KEYS } from './keys';

/**
 * First set-up of a new database (`npm run db:migrate`): switches on every feature that is free to run, so teachers get
 * the starter pack; AI features stay off ("Coming soon"). Does nothing once any switch exists, so an admin's choices are
 * never overwritten. Returns how many features it switched on.
 */
export async function switchOnStarterPack(db: Db): Promise<number> {
  const [existing] = await db.select({ key: platformFeatures.key }).from(platformFeatures).limit(1);
  if (existing) return 0;
  const free = FEATURE_KEYS.filter((k) => !AI_FEATURES.includes(k));
  await db
    .insert(platformFeatures)
    .values(
      free.map((key) => ({
        key,
        status: 'on' as const,
        monthlyPricePaise: FEATURE_CATALOG[key].defaultPricePaise,
      })),
    )
    .onConflictDoNothing();
  return free.length;
}
