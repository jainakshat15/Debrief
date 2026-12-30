import type { AppJob, AppState } from '@/lib/desktop/bridge';

/** What a recording is waiting for or doing, in one short line. */
export function jobText(job: AppJob, state: Pick<AppState, 'models' | 'signedIn' | 'online'>): string {
  if (job.phase === 'done') return 'Transcript saved';
  if (job.phase === 'failed') return job.message ?? 'Couldn’t be turned into text.';
  if (job.paused)
    return job.progress > 0 && job.phase !== 'waiting'
      ? `Paused at ${Math.round(job.progress * 100)}%`
      : 'Paused';
  if (job.phase === 'downloading') return 'Getting the video';
  if (job.phase === 'transcribing') return 'Turning speech into text';
  if (job.phase === 'sending') return 'Saving the transcript';
  if (job.message) return job.message;
  if (state.signedIn === false) return 'Waiting for you to sign in';
  if (!state.models.some((m) => m.inUse && m.status === 'ready')) return 'Waiting for the speech model';
  return 'Waiting';
}
