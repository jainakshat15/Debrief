import { describe, expect, it } from 'vitest';
import { defaultDataDir, EnvError, parseEnv } from './env';

const prodBase = {
  NODE_ENV: 'production',
  BETTER_AUTH_SECRET: 'x'.repeat(40),
  CRON_SECRET: 'c'.repeat(32),
  DATABASE_URL: 'postgres://u:p@db:5432/debrief',
  OPENROUTER_API_KEY: 'sk-or-test',
  RECALL_API_KEY: 'recall-key',
  RECALL_WEBHOOK_SECRET: 'whsec_dGVzdA==',
  RESEND_API_KEY: 're_test',
  S3_BUCKET: 'debrief',
} as const;

function problems(source: Record<string, string | undefined>): string[] {
  try {
    parseEnv(source);
    return [];
  } catch (e) {
    if (e instanceof EnvError) return e.problems;
    throw e;
  }
}

describe('parseEnv', () => {
  it('runs fully local in development with no variables', () => {
    const env = parseEnv({ NODE_ENV: 'development', DATA_DIR: '/tmp/debrief-data' });
    expect(env.db).toMatchObject({ kind: 'pglite', autoMigrate: true });
    expect(env.db.pgliteDir?.replaceAll('\\', '/')).toBe('/tmp/debrief-data/pglite');
    expect(env.storage).toMatchObject({ provider: 'local-fs' });
    expect(env.storage.provider === 'local-fs' && env.storage.dir.replaceAll('\\', '/')).toBe('/tmp/debrief-data/files');
    expect(env.auth.rateLimit).toEqual({ enabled: false, signInPerMinute: 10 });
    expect(env.ai.provider).toBe('fake');
    expect(env.recall.provider).toBe('none');
    expect(env.email.provider).toBe('console');
    expect(env.storage.provider).toBe('local-fs');
    expect(env.jobs.inline).toBe(true);
    expect(env.appUrl).toBe('http://localhost:3000');
  });

  it('uses in-memory PGlite in tests', () => {
    expect(parseEnv({ NODE_ENV: 'test' }).db.pgliteDir).toBeNull();
  });

  it('keeps local data outside the repository by default, one folder per checkout', () => {
    const repo = process.cwd();
    const dir = defaultDataDir({ LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }, repo, 'win32');
    expect(dir.startsWith('C:\\Users\\me\\AppData\\Local')).toBe(true);
    expect(dir).not.toContain(repo);
    expect(defaultDataDir({}, '/work/debrief', 'linux')).not.toBe(defaultDataDir({}, '/work/other/debrief', 'linux'));
    expect(defaultDataDir({ XDG_DATA_HOME: '/xdg' }, '/work/debrief', 'linux').replaceAll('\\', '/')).toMatch(
      /^\/xdg\/debrief\/debrief-[0-9a-f]{8}$/,
    );
    const env = parseEnv({ NODE_ENV: 'development' });
    expect(env.db.pgliteDir?.startsWith(repo)).toBe(false);
  });

  it('rate-limits auth in production unless turned off', () => {
    expect(parseEnv(prodBase).auth.rateLimit).toEqual({ enabled: true, signInPerMinute: 10 });
    expect(parseEnv({ ...prodBase, AUTH_RATE_LIMIT: 'false' }).auth.rateLimit.enabled).toBe(false);
    expect(parseEnv({ ...prodBase, AUTH_SIGN_IN_MAX_PER_MINUTE: '50' }).auth.rateLimit.signInPerMinute).toBe(50);
  });

  it('picks real providers when keys are present', () => {
    const env = parseEnv(prodBase);
    expect(env.ai.provider).toBe('openrouter');
    expect(env.recall).toMatchObject({
      provider: 'recall',
      baseUrl: 'https://us-east-1.recall.ai',
      webhookSecrets: ['whsec_dGVzdA=='],
    });
    expect(env.email.provider).toBe('resend');
    expect(env.storage.provider).toBe('s3');
    expect(env.db.kind).toBe('postgres');
    expect(env.jobs.inline).toBe(false);
    expect(env.jobs.serverless).toBe(false);
    expect(env.auth.requireEmailVerification).toBe(true);
  });

  it('runs jobs inside the app on Vercel, where nothing keeps running', () => {
    expect(parseEnv({ ...prodBase, VERCEL: '1' }).jobs).toMatchObject({ inline: true, serverless: true });
    expect(parseEnv({ ...prodBase, VERCEL: '1', JOBS_INLINE: 'false' }).jobs.inline).toBe(false);
  });

  it('fails fast in production with a readable list of every problem', () => {
    const p = problems({ NODE_ENV: 'production' });
    expect(p.join('\n')).toMatch(/BETTER_AUTH_SECRET/);
    expect(p.join('\n')).toMatch(/OPENROUTER_API_KEY/);
    // The meeting bot is optional.
    expect(p.join('\n')).not.toMatch(/RECALL/);
    expect(p.join('\n')).toMatch(/RESEND_API_KEY/);
    expect(p.join('\n')).toMatch(/CRON_SECRET/);
  });

  it('switches the meeting bot on with the Recall key only', () => {
    expect(parseEnv(prodBase).recall.provider).toBe('RECALL_API_KEY' in prodBase ? 'recall' : 'none');
    expect(parseEnv({ RECALL_API_KEY: 'k', RECALL_WEBHOOK_SECRET: 'whsec_a' }).recall.provider).toBe('recall');
    expect(parseEnv({ RECALL_API_KEY: '', RECALL_PROVIDER: '' }).recall.provider).toBe('none');
  });

  it('finds its own address on Vercel', () => {
    const vercel = { VERCEL_PROJECT_PRODUCTION_URL: 'debrief.vercel.app' };
    expect(parseEnv(vercel).appUrl).toBe('https://debrief.vercel.app');
    expect(parseEnv({ ...vercel, APP_URL: 'https://debrief.example/' }).appUrl).toBe('https://debrief.example');
  });

  it('uses the Google client for Drive recordings', () => {
    expect(parseEnv({}).drive).toBeNull();
    expect(parseEnv({ GOOGLE_CLIENT_ID: 'i', GOOGLE_CLIENT_SECRET: 's' }).drive).toMatchObject({
      clientId: 'i',
      apiBaseUrl: 'https://www.googleapis.com',
    });
  });

  it('refuses local-fs storage in production', () => {
    expect(problems({ ...prodBase, STORAGE_PROVIDER: 'local-fs' }).join()).toMatch(/local-fs/);
  });

  it('allows explicit fake providers in production (e2e)', () => {
    const env = parseEnv({
      NODE_ENV: 'production',
      BETTER_AUTH_SECRET: 'y'.repeat(40),
      CRON_SECRET: 'z'.repeat(20),
      AI_PROVIDER: 'fake',
      RECALL_PROVIDER: 'fake',
      EMAIL_PROVIDER: 'console',
      DATABASE_URL: 'pglite://.data/e2e',
    });
    expect(env.ai.provider).toBe('fake');
    expect(env.storage.provider).toBe('none');
  });

  it('validates shapes', () => {
    expect(problems({ DATABASE_URL: 'mysql://x' }).join()).toMatch(/DATABASE_URL/);
    expect(problems({ RECALL_WEBHOOK_SECRET: 'nope' }).join()).toMatch(/whsec_/);
    expect(problems({ GOOGLE_CLIENT_ID: 'only-id' }).join()).toMatch(/GOOGLE_CLIENT_ID/);
    expect(problems({ WORKER_CONCURRENCY: 'abc' }).join()).toMatch(/WORKER_CONCURRENCY/);
    expect(problems({ RECALL_REGION: 'mars-1' }).join()).toMatch(/RECALL_REGION/);
  });

  it('supports several webhook secrets for rotation and region URLs', () => {
    const env = parseEnv({ RECALL_WEBHOOK_SECRET: 'whsec_a, whsec_b', RECALL_REGION: 'eu-central-1' });
    expect(env.recall.webhookSecrets).toEqual(['whsec_a', 'whsec_b']);
    expect(env.recall.baseUrl).toBe('https://eu-central-1.recall.ai');
  });
});
