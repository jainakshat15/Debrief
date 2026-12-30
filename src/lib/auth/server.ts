import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { eq } from 'drizzle-orm';
import { accounts, memberships, rateLimits, sessions, users, verifications, type UsageRole } from '@/db/schema';
import { getDb } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { getEnv } from '@/lib/env';
import { newId, type IdPrefix } from '@/lib/ids';
import { desktopLink } from './desktop-link';
import { logger } from '@/lib/logger';
import { track } from '@/lib/usage';
import { zTimeZone } from '@/lib/validation';

/** Better Auth model → our id prefix. */
const MODEL_PREFIX: Record<string, IdPrefix> = {
  user: 'usr',
  session: 'ses',
  account: 'acc',
  verification: 'ver',
  rateLimit: 'rl',
};

/** Extra user columns exposed through Better Auth. Also mirrored in ./client.ts. */
export const userAdditionalFields = {
  platformRole: { type: 'string', required: false, input: false },
  // Validated: an unknown zone would crash every date format for this user.
  timeZone: {
    type: 'string',
    required: false,
    defaultValue: 'Asia/Kolkata',
    input: true,
    validator: { input: zTimeZone },
  },
} as const;

function createAuth() {
  const env = getEnv();
  return betterAuth({
    appName: 'Debrief',
    baseURL: env.auth.url,
    secret: env.auth.secret,
    trustedOrigins: [env.appUrl, env.auth.url],
    database: drizzleAdapter(getDb(), {
      provider: 'pg',
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
        rateLimit: rateLimits,
      },
    }),
    advanced: {
      cookiePrefix: 'debrief',
      useSecureCookies: env.isProd,
      database: {
        generateId: ({ model }) => newId(MODEL_PREFIX[model] ?? 'ver'),
      },
    },
    user: {
      additionalFields: userAdditionalFields,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      requireEmailVerification: env.auth.requireEmailVerification,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({ to: user.email, template: 'reset-password', data: { name: user.name, url } });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail({ to: user.email, template: 'verify-email', data: { name: user.name, url } });
      },
    },
    socialProviders: env.auth.google
      ? {
          google: {
            clientId: env.auth.google.clientId,
            clientSecret: env.auth.google.clientSecret,
            prompt: 'select_account',
          },
        }
      : {},
    account: {
      accountLinking: { enabled: true, trustedProviders: ['google'] },
    },
    rateLimit: {
      // On in production; AUTH_RATE_LIMIT=false turns it off (e2e runs sign in many times from one IP).
      enabled: env.auth.rateLimit.enabled,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: env.auth.rateLimit.signInPerMinute },
        '/sign-up/email': { window: 60, max: 5 },
        '/request-password-reset': { window: 60, max: 5 },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Disabled accounts cannot start a session.
          before: async (session) => {
            const [user] = await getDb()
              .select({ disabledAt: users.disabledAt })
              .from(users)
              .where(eq(users.id, session.userId))
              .limit(1);
            if (user?.disabledAt) {
              logger.warn({ userId: session.userId }, 'auth: blocked sign-in for disabled user');
              return false;
            }
            return { data: session };
          },
          // Usage for the admin dashboard (daily active users by role). `track` never throws.
          after: async (session) => {
            await trackSignIn(session.userId);
          },
        },
      },
    },
    plugins: [desktopLink(), nextCookies()],
  });
}

/** Records `platform.signed_in`, attributed to the person's main role (admin, then teacher, then student). */
export async function trackSignIn(userId: string): Promise<void> {
  try {
    const db = getDb();
    const [[user], roles] = await Promise.all([
      db.select({ platformRole: users.platformRole }).from(users).where(eq(users.id, userId)).limit(1),
      db.select({ role: memberships.role, orgId: memberships.orgId }).from(memberships).where(eq(memberships.userId, userId)),
    ]);
    const teaching = roles.find((r) => r.role === 'teacher');
    const role: UsageRole =
      user?.platformRole === 'admin' ? 'admin' : teaching ? 'teacher' : roles.length ? 'student' : 'system';
    await track(
      { kind: 'explicit', userId, role, orgId: teaching?.orgId ?? null, teacherId: teaching ? userId : null },
      'platform.signed_in',
    );
  } catch (error) {
    logger.warn({ err: error, userId }, 'auth: sign-in tracking failed');
  }
}

export type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { __debriefAuth?: Auth };

/** The Better Auth instance (created lazily so builds don't need runtime secrets). */
export function getAuth(): Auth {
  globalForAuth.__debriefAuth ??= createAuth();
  return globalForAuth.__debriefAuth;
}

/** Test helper: forget the cached instance (e.g. after swapping the database). */
export function resetAuthForTests(): void {
  globalForAuth.__debriefAuth = undefined;
}
