import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { z } from 'zod';

/**
 * Environment variables, validated with zod.
 *
 * - `getEnv()` parses `process.env` once (lazily, so `next build` works without runtime secrets) and fails fast with
 *   a readable list of problems. `src/instrumentation.ts` calls it on server start.
 * - Server code imports `getEnv`; client code only reads `clientEnv` (NEXT_PUBLIC_* values inlined at build time).
 * - Every variable is documented in `.env.example`.
 */

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no', ''])
  .optional()
  .transform((v) => (v === undefined || v === '' ? undefined : v === 'true' || v === '1' || v === 'yes'));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

const intWithDefault = (fallback: number, min = 0) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === '') return fallback;
      const n = Number(v);
      if (!Number.isInteger(n) || n < min) {
        ctx.addIssue({ code: 'custom', message: `must be an integer ≥ ${min}` });
        return z.NEVER;
      }
      return n;
    });

/**
 * Default home of local development data (PGlite database, local-fs files): a per-checkout folder in the user's
 * data directory, OUTSIDE the repository so the dev server's file watcher never sees database writes (Turbopack
 * re-compiles in a loop when PGlite writes inside the watched tree). Each checkout/worktree gets its own folder.
 */
export function defaultDataDir(
  source: Record<string, string | undefined>,
  cwd: string = process.cwd(),
  platform: NodeJS.Platform = process.platform,
): string {
  const base =
    platform === 'win32'
      ? (source.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'))
      : platform === 'darwin'
        ? join(homedir(), 'Library', 'Application Support')
        : (source.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'));
  const slug = `${basename(cwd).replace(/[^\w.-]+/g, '-') || 'app'}-${createHash('sha256').update(cwd).digest('hex').slice(0, 8)}`;
  return join(base, 'debrief', slug);
}

export const RECALL_REGIONS = ['us-east-1', 'us-west-2', 'eu-central-1', 'ap-northeast-1'] as const;
export type RecallRegion = (typeof RECALL_REGIONS)[number];

const rawSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: optionalString,
  NEXT_PUBLIC_APP_URL: optionalString,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),

  DATA_DIR: optionalString,
  DATABASE_URL: optionalString,
  DB_POOL_MAX: intWithDefault(10, 1),
  DB_AUTO_MIGRATE: bool,

  BETTER_AUTH_SECRET: optionalString,
  BETTER_AUTH_URL: optionalString,
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_OAUTH_BASE_URL: optionalString,
  GOOGLE_API_BASE_URL: optionalString,
  EXTENSION_STORE_URL: optionalString,
  AUTH_REQUIRE_EMAIL_VERIFICATION: bool,
  AUTH_RATE_LIMIT: bool,
  AUTH_SIGN_IN_MAX_PER_MINUTE: intWithDefault(10, 1),

  AI_PROVIDER: z.enum(['openrouter', 'fake']).optional(),
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_BASE_URL: optionalString,
  AI_TIMEOUT_MS: intWithDefault(90_000, 1000),
  AI_MAX_RETRIES: intWithDefault(2, 0),

  RECALL_PROVIDER: z
    .enum(['recall', 'fake', ''])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  RECALL_API_KEY: optionalString,
  RECALL_REGION: z.enum(RECALL_REGIONS).default('us-east-1'),
  RECALL_BASE_URL: optionalString,
  RECALL_WEBHOOK_SECRET: optionalString,
  RECALL_BOT_NAME: z.string().default('Debrief Notetaker'),

  STORAGE_PROVIDER: z
    .enum(['s3', 'local-fs', ''])
    .optional()
    .transform((v) => (v === '' ? undefined : v)),
  S3_BUCKET: optionalString,
  S3_PREFIX: optionalString,
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: optionalString,
  S3_PUBLIC_ENDPOINT: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  S3_FORCE_PATH_STYLE: bool,
  LOCAL_FILES_DIR: optionalString,
  MAX_UPLOAD_MB: intWithDefault(2048, 1),

  EMAIL_PROVIDER: z.enum(['resend', 'console']).optional(),
  RESEND_API_KEY: optionalString,
  EMAIL_FROM: z.string().default('Debrief <no-reply@debrief.local>'),

  CRON_SECRET: optionalString,
  JOBS_INLINE: bool,
  WORKER_CONCURRENCY: intWithDefault(4, 1),
  WORKER_POLL_MS: intWithDefault(1000, 50),
  JOB_LOCK_TIMEOUT_MS: intWithDefault(15 * 60_000, 1000),
});

export interface ServerEnv {
  nodeEnv: 'development' | 'test' | 'production';
  isProd: boolean;
  isTest: boolean;
  appUrl: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  db: {
    url: string;
    kind: 'postgres' | 'pglite';
    pgliteDir: string | null;
    poolMax: number;
    autoMigrate: boolean;
  };
  auth: {
    secret: string;
    url: string;
    requireEmailVerification: boolean;
    google: { clientId: string; clientSecret: string } | null;
    /** Better Auth rate limits (sign-in, sign-up, password reset). */
    rateLimit: { enabled: boolean; signInPerMinute: number };
  };
  ai: {
    provider: 'openrouter' | 'fake';
    apiKey: string | null;
    baseUrl: string;
    timeoutMs: number;
    maxRetries: number;
  };
  /** Google Drive for class recordings: uses the Google OAuth client above; null when it isn't configured. */
  drive: { clientId: string; clientSecret: string; oauthBaseUrl: string; apiBaseUrl: string } | null;
  /** Chrome Web Store page of the class recorder; null = teachers download it from this app. */
  extensionStoreUrl: string | null;
  recall: {
    /** `none` (no API key): every meeting-bot feature is hidden and refused. `fake` only when asked for explicitly. */
    provider: 'recall' | 'fake' | 'none';
    apiKey: string | null;
    region: RecallRegion;
    baseUrl: string;
    /** One or more `whsec_…` secrets (comma separated in env) — several are valid during rotation. */
    webhookSecrets: string[];
    botName: string;
  };
  storage:
    | {
        provider: 's3';
        bucket: string;
        /** Folder in the bucket, so it can be shared with other apps. */
        prefix: string;
        region: string;
        endpoint: string | null;
        publicEndpoint: string | null;
        accessKeyId: string | null;
        secretAccessKey: string | null;
        forcePathStyle: boolean;
        maxUploadBytes: number;
      }
    | { provider: 'local-fs'; dir: string; maxUploadBytes: number }
    | { provider: 'none'; maxUploadBytes: number };
  email: { provider: 'resend' | 'console'; apiKey: string | null; from: string };
  jobs: {
    cronSecret: string | null;
    inline: boolean;
    /** Vercel: no process keeps running, so due jobs run after requests instead of on a timer. */
    serverless: boolean;
    concurrency: number;
    pollMs: number;
    lockTimeoutMs: number;
  };
}

const DEV_AUTH_SECRET = 'dev-only-insecure-secret-change-me-0123456789';

export class EnvError extends Error {
  override readonly name = 'EnvError';
  constructor(readonly problems: string[]) {
    super(
      `Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}\nSee .env.example.`,
    );
  }
}

/** Pure parser (exported for tests). */
export function parseEnv(source: Record<string, string | undefined>): ServerEnv {
  const parsed = rawSchema.safeParse(source);
  if (!parsed.success) {
    throw new EnvError(parsed.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`));
  }
  const e = parsed.data;
  const problems: string[] = [];
  const isProd = e.NODE_ENV === 'production';
  const isTest = e.NODE_ENV === 'test';

  // On Vercel without APP_URL: the project's production domain (Vercel sets it, without https://).
  const vercelUrl = source.VERCEL_PROJECT_PRODUCTION_URL && `https://${source.VERCEL_PROJECT_PRODUCTION_URL}`;
  const appUrl = (
    e.APP_URL ??
    e.NEXT_PUBLIC_APP_URL ??
    e.BETTER_AUTH_URL ??
    (vercelUrl || 'http://localhost:3000')
  ).replace(/\/+$/, '');
  try {
    new URL(appUrl);
  } catch {
    problems.push(`APP_URL: "${appUrl}" is not a valid URL`);
  }

  // ----- database -----
  const dataDir = e.DATA_DIR ?? defaultDataDir(source);
  const dbUrl = e.DATABASE_URL ?? (isTest ? 'pglite://memory' : `pglite://${join(dataDir, 'pglite')}`);
  let dbKind: 'postgres' | 'pglite';
  let pgliteDir: string | null = null;
  if (dbUrl.startsWith('pglite://')) {
    dbKind = 'pglite';
    const rest = dbUrl.slice('pglite://'.length);
    pgliteDir = rest === '' || rest === 'memory' ? null : rest;
  } else if (dbUrl.startsWith('postgres://') || dbUrl.startsWith('postgresql://')) {
    dbKind = 'postgres';
  } else {
    dbKind = 'postgres';
    problems.push('DATABASE_URL: must start with postgres://, postgresql:// or pglite://');
  }

  // ----- auth -----
  const secret = e.BETTER_AUTH_SECRET ?? (isProd ? undefined : DEV_AUTH_SECRET);
  if (!secret)
    problems.push('BETTER_AUTH_SECRET: required in production (generate with `openssl rand -base64 32`)');
  else if (isProd && secret.length < 32) problems.push('BETTER_AUTH_SECRET: must be at least 32 characters');
  else if (isProd && secret === DEV_AUTH_SECRET)
    problems.push('BETTER_AUTH_SECRET: replace the development default');
  if (Boolean(e.GOOGLE_CLIENT_ID) !== Boolean(e.GOOGLE_CLIENT_SECRET)) {
    problems.push('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET: set both or neither');
  }

  // ----- AI -----
  const aiProvider = e.AI_PROVIDER ?? (e.OPENROUTER_API_KEY ? 'openrouter' : isProd ? undefined : 'fake');
  if (!aiProvider)
    problems.push('OPENROUTER_API_KEY: required in production (or set AI_PROVIDER=fake explicitly)');
  if (aiProvider === 'openrouter' && !e.OPENROUTER_API_KEY)
    problems.push('OPENROUTER_API_KEY: required when AI_PROVIDER=openrouter');

  // ----- Recall -----
  // Optional: the API key switches the meeting bot on everywhere. Without it there is no bot.
  const recallProvider = e.RECALL_PROVIDER ?? (e.RECALL_API_KEY ? 'recall' : 'none');
  const webhookSecrets = (e.RECALL_WEBHOOK_SECRET ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (recallProvider === 'recall') {
    if (!e.RECALL_API_KEY) problems.push('RECALL_API_KEY: required when RECALL_PROVIDER=recall');
    if (webhookSecrets.length === 0)
      problems.push('RECALL_WEBHOOK_SECRET: required when RECALL_PROVIDER=recall');
  }
  for (const s of webhookSecrets) {
    if (!s.startsWith('whsec_'))
      problems.push('RECALL_WEBHOOK_SECRET: every secret must start with "whsec_"');
  }

  // ----- storage -----
  const maxUploadBytes = e.MAX_UPLOAD_MB * 1024 * 1024;
  const storageProvider = e.STORAGE_PROVIDER ?? (e.S3_BUCKET ? 's3' : isProd ? 'none' : 'local-fs');
  let storage: ServerEnv['storage'];
  if (storageProvider === 's3') {
    if (!e.S3_BUCKET) problems.push('S3_BUCKET: required when STORAGE_PROVIDER=s3');
    storage = {
      provider: 's3',
      bucket: e.S3_BUCKET ?? '',
      prefix: e.S3_PREFIX?.replace(/^\/+|\/+$/g, '') || 'debrief',
      region: e.S3_REGION,
      endpoint: e.S3_ENDPOINT ?? null,
      publicEndpoint: e.S3_PUBLIC_ENDPOINT ?? null,
      accessKeyId: e.S3_ACCESS_KEY_ID ?? null,
      secretAccessKey: e.S3_SECRET_ACCESS_KEY ?? null,
      forcePathStyle: e.S3_FORCE_PATH_STYLE ?? Boolean(e.S3_ENDPOINT),
      maxUploadBytes,
    };
  } else if (storageProvider === 'local-fs') {
    if (isProd)
      problems.push('STORAGE_PROVIDER=local-fs is for development only; configure S3 in production');
    storage = { provider: 'local-fs', dir: e.LOCAL_FILES_DIR ?? join(dataDir, 'files'), maxUploadBytes };
  } else {
    storage = { provider: 'none', maxUploadBytes };
  }

  // ----- email -----
  const emailProvider = e.EMAIL_PROVIDER ?? (e.RESEND_API_KEY ? 'resend' : isProd ? undefined : 'console');
  if (!emailProvider)
    problems.push('RESEND_API_KEY: required in production (or set EMAIL_PROVIDER=console explicitly)');
  if (emailProvider === 'resend' && !e.RESEND_API_KEY)
    problems.push('RESEND_API_KEY: required when EMAIL_PROVIDER=resend');

  // ----- jobs -----
  if (isProd && !e.CRON_SECRET)
    problems.push('CRON_SECRET: required in production (protects /api/cron/jobs)');
  if (e.CRON_SECRET && e.CRON_SECRET.length < 16)
    problems.push('CRON_SECRET: must be at least 16 characters');

  if (problems.length) throw new EnvError(problems);

  return {
    nodeEnv: e.NODE_ENV,
    isProd,
    isTest,
    appUrl,
    logLevel: e.LOG_LEVEL ?? (isTest ? 'silent' : isProd ? 'info' : 'debug'),
    db: {
      url: dbUrl,
      kind: dbKind,
      pgliteDir,
      poolMax: e.DB_POOL_MAX,
      autoMigrate: e.DB_AUTO_MIGRATE ?? dbKind === 'pglite',
    },
    auth: {
      secret: secret ?? '',
      url: (e.BETTER_AUTH_URL ?? appUrl).replace(/\/+$/, ''),
      requireEmailVerification: e.AUTH_REQUIRE_EMAIL_VERIFICATION ?? isProd,
      google:
        e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
          ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET }
          : null,
      rateLimit: {
        enabled: e.AUTH_RATE_LIMIT ?? (isProd && !isTest),
        signInPerMinute: e.AUTH_SIGN_IN_MAX_PER_MINUTE,
      },
    },
    ai: {
      provider: aiProvider ?? 'fake',
      apiKey: e.OPENROUTER_API_KEY ?? null,
      baseUrl: (e.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
      timeoutMs: e.AI_TIMEOUT_MS,
      maxRetries: e.AI_MAX_RETRIES,
    },
    drive:
      e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
        ? {
            clientId: e.GOOGLE_CLIENT_ID,
            clientSecret: e.GOOGLE_CLIENT_SECRET,
            oauthBaseUrl: (e.GOOGLE_OAUTH_BASE_URL ?? '').replace(/\/+$/, ''),
            apiBaseUrl: (e.GOOGLE_API_BASE_URL ?? 'https://www.googleapis.com').replace(/\/+$/, ''),
          }
        : null,
    extensionStoreUrl: e.EXTENSION_STORE_URL ?? null,
    recall: {
      provider: recallProvider,
      apiKey: e.RECALL_API_KEY ?? null,
      region: e.RECALL_REGION,
      baseUrl: (e.RECALL_BASE_URL ?? `https://${e.RECALL_REGION}.recall.ai`).replace(/\/+$/, ''),
      webhookSecrets,
      botName: e.RECALL_BOT_NAME,
    },
    storage,
    email: { provider: emailProvider ?? 'console', apiKey: e.RESEND_API_KEY ?? null, from: e.EMAIL_FROM },
    jobs: {
      cronSecret: e.CRON_SECRET ?? null,
      inline: e.JOBS_INLINE ?? (dbKind === 'pglite' || source.VERCEL === '1'),
      serverless: source.VERCEL === '1',
      concurrency: e.WORKER_CONCURRENCY,
      pollMs: e.WORKER_POLL_MS,
      lockTimeoutMs: e.JOB_LOCK_TIMEOUT_MS,
    },
  };
}

let cached: ServerEnv | null = null;

/** Validated server environment (parsed once per process). */
export function getEnv(): ServerEnv {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Test helper: override or reset the cached env. */
export function setEnvForTests(overrides: Record<string, string | undefined> | null): void {
  cached = overrides === null ? null : parseEnv({ ...process.env, ...overrides });
}

/** Values safe to expose to the browser (inlined at build time). */
export const clientEnv = {
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? '',
} as const;
