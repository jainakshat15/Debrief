import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';

/** The background job this code runs in, if any. */
export interface JobScope {
  jobId: string;
  createdAt: Date;
  /** The job asked a model on the teacher's computer: its answers are cleaned up when the job ends. */
  usedLocalAi: boolean;
}

export const jobScope = new AsyncLocalStorage<JobScope>();

/**
 * Not a failure: the job needs an answer from the teacher's computer first. The runner puts it back in the queue
 * without using up an attempt, and the answer wakes it. Code that catches errors to record them must let this pass
 * (`isJobWaiting`).
 */
export class JobWaiting extends Error {
  override readonly name = 'JobWaiting';
  constructor(readonly requestId: string) {
    super('Waiting for the AI on the teacher’s computer.');
  }
}

export const isJobWaiting = (error: unknown): error is JobWaiting => error instanceof JobWaiting;
