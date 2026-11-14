import 'server-only';
import type { z } from 'zod';
import { DEFAULT_TIME_ZONE, isValidTimeZone } from '@/lib/dates';
import { errorForLog, logger } from '@/lib/logger';
import { nextCronOccurrence, parseCron, type CronExpression } from './cron';
import type { JobDefinition, JobRegistry } from './define';
import { enqueue } from './queue';

/** A recurring job: `job` is enqueued once per fire time of `cron` (wall clock in `timeZone`). */
export interface ScheduleDefinition {
  /** Unique, usually the job name ("notifications.daily_digest"). Part of the per-period dedupe key. */
  readonly name: string;
  readonly job: JobDefinition;
  readonly cron: CronExpression;
  readonly timeZone: string;
  /** Payload for the run that fires at `firesAt`. */
  payload(firesAt: Date): unknown;
}

export interface DefineScheduleInput<S extends z.ZodType> {
  /** Defaults to the job's name. */
  name?: string;
  job: JobDefinition<S>;
  /** Five-field cron, e.g. `'30 1 * * *'` (01:30 daily), `'0 18 * * 1-5'`, `'*\/15 * * * *'`. */
  cron: string;
  /** Wall-clock zone for `cron` (default Asia/Kolkata). */
  timeZone?: string;
  /** Payload for each run (default `{}`); validated against the job's schema at definition and enqueue time. */
  payload?: (firesAt: Date) => z.input<S>;
}

/**
 * Declares a recurring job. Register schedules in the feature's `jobs.ts` (`export const schedules = [...]`); the
 * worker, the inline poller and the cron route keep the next run of each schedule queued (`createScheduler`).
 * Runs are idempotent per period: the dedupe key is `schedule:<name>:<fire time>`, so any number of processes may
 * tick at once and a run is queued exactly once. Feature jobs are still re-checked by the runner when they run.
 *
 *   export const nightly = defineSchedule({ job: nightlySweepJob, cron: '30 1 * * *' });
 */
export function defineSchedule<S extends z.ZodType>(input: DefineScheduleInput<S>): ScheduleDefinition {
  const timeZone = input.timeZone ?? DEFAULT_TIME_ZONE;
  if (!isValidTimeZone(timeZone)) throw new RangeError(`Invalid time zone for schedule: ${timeZone}`);
  const cron = parseCron(input.cron);
  const payload = input.payload ?? (() => ({}));
  const sample = input.job.schema.safeParse(payload(new Date()));
  if (!sample.success) throw new Error(`Schedule ${input.name ?? input.job.name}: payload does not match the job schema`);
  return {
    name: input.name ?? input.job.name,
    job: input.job,
    cron,
    timeZone,
    payload,
  };
}

export function scheduleDedupeKey(schedule: Pick<ScheduleDefinition, 'name'>, firesAt: Date): string {
  return `schedule:${schedule.name}:${firesAt.toISOString()}`;
}

export interface Scheduler {
  readonly schedules: readonly ScheduleDefinition[];
  /**
   * Makes sure the next run of every schedule is queued. Cheap to call often: the database is touched only when a
   * schedule's next fire time changes (once per period per process). Never throws; returns how many runs were
   * newly queued.
   */
  tick(now?: Date): Promise<number>;
}

/** Builds the scheduler for a list of schedules (rejects duplicate names). */
export function createScheduler(list: readonly ScheduleDefinition[], registry?: JobRegistry): Scheduler {
  const names = new Set<string>();
  for (const s of list) {
    if (names.has(s.name)) throw new Error(`Duplicate schedule name: ${s.name}`);
    names.add(s.name);
    if (registry && registry.get(s.job.name) !== s.job) {
      throw new Error(`Schedule ${s.name}: job ${s.job.name} is not in the job registry`);
    }
  }
  const ensured = new Map<string, string>();
  return {
    schedules: list,
    async tick(now = new Date()) {
      let queued = 0;
      for (const s of list) {
        try {
          const firesAt = nextCronOccurrence(s.cron, now, s.timeZone);
          if (!firesAt) continue;
          const key = scheduleDedupeKey(s, firesAt);
          if (ensured.get(s.name) === key) continue;
          const result = await enqueue(s.job, s.payload(firesAt), { runAt: firesAt, dedupeKey: key });
          ensured.set(s.name, key);
          if (!result.deduped) {
            queued += 1;
            logger.info({ schedule: s.name, runAt: firesAt.toISOString() }, 'jobs: scheduled next run');
          }
        } catch (error) {
          logger.error({ err: errorForLog(error), schedule: s.name }, 'jobs: scheduling failed');
        }
      }
      return queued;
    },
  };
}
