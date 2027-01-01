'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Talks to the desktop app when the website runs inside it (`desktop/src/shell.rs` has the other side).
 * In a normal browser `getDesktopApp()` is null and everything here does nothing.
 */
export interface DesktopApp {
  version: string;
  os: 'windows' | 'macos' | 'linux';
  site: string;
}
export type ModelStatus = 'none' | 'waiting' | 'downloading' | 'paused' | 'ready' | 'failed';
export interface AppModel {
  id: string;
  name: string;
  summary: string;
  tags: string[];
  languages: string[];
  sizeBytes: number;
  ramGb: number;
  cores: number;
  fit: 'good' | 'slow' | 'too_big';
  suggested: boolean;
  inUse: boolean;
  status: ModelStatus;
  message: string | null;
  doneBytes: number;
}
export interface AppJob {
  id: string;
  classId: string;
  title: string;
  userId: string;
  phase: 'waiting' | 'downloading' | 'transcribing' | 'sending' | 'done' | 'failed';
  paused: boolean;
  progress: number;
  message: string | null;
  finishedAt: number | null;
}
export interface AppSettings {
  autoTranscribe: boolean;
  language: 'auto' | 'hi' | 'en';
  autoUpdate: boolean;
}
export interface AppState {
  version: string;
  os: DesktopApp['os'];
  /** `realCores` and `appleChip`: from version 1.1.0. */
  hardware: { cpu: string; cores: number; ramGb: number; realCores?: number; appleChip?: boolean };
  freeDiskBytes: number | null;
  models: AppModel[];
  jobs: AppJob[];
  settings: AppSettings;
  signedIn: boolean | null;
  online: boolean;
  update: {
    stage: 'current' | 'checking' | 'available' | 'downloading' | 'ready';
    version: string | null;
    doneBytes: number;
    totalBytes: number | null;
    message: string | null;
    checkedAt: number | null;
  };
  /** From version 1.1.0. */
  ai?: AiState;
  /** From version 1.2.0. `here`: this system has no uninstaller, the app removes itself (Mac, Linux AppImage). */
  uninstall?: 'here' | 'system';
}
export interface AiState {
  /** Our own models run on this kind of computer. */
  supported: boolean;
  models: { id: string; sizeBytes: number; doneBytes: number; status: ModelStatus; message: string | null }[];
  ollama: { version: string; newEnough: boolean; models: { name: string; sizeBytes: number }[] } | null;
  chosen: { runtime: 'builtin' | 'ollama'; model: string; connected: boolean; message: string | null } | null;
  starting: boolean;
  working: boolean;
}
export interface AiAction {
  runtime: 'builtin' | 'ollama';
  id: string;
  action: 'download' | 'pause' | 'delete' | 'use' | 'stop';
}
export interface AppRecording {
  id: string;
  orgId: string;
  classId: string;
  title: string;
  durationSec: number | null;
}

interface Commands {
  app_state: [undefined, AppState];
  model_action: [{ id: string; action: 'download' | 'pause' | 'delete' | 'use' }, null];
  ai_action: [AiAction, null];
  ai_wake: [undefined, null];
  job_action: [{ id: string; action: 'pause' | 'resume' | 'retry' | 'remove' }, null];
  transcribe: [{ recording: AppRecording; userId: string | null }, null];
  check_recordings: [undefined, null];
  set_settings: [{ settings: AppSettings }, null];
  update_action: [{ action: 'check' | 'install' }, null];
  uninstall: [undefined, null];
  open_external: [{ url: string }, null];
}

declare global {
  interface Window {
    debriefApp?: DesktopApp;
    __TAURI_INTERNALS__?: { invoke: (command: string, args?: unknown) => Promise<unknown> };
  }
}

export function getDesktopApp(): DesktopApp | null {
  if (typeof window === 'undefined' || !window.__TAURI_INTERNALS__) return null;
  return window.debriefApp ?? null;
}

const never = () => () => {};
/** The app we run in, null in a browser (and while the page is still starting). */
export function useDesktopApp(): DesktopApp | null {
  return useSyncExternalStore(never, getDesktopApp, () => null);
}

/** Rejects with a sentence that can be shown to the person. */
export async function tellApp<K extends keyof Commands>(
  command: K,
  args?: Commands[K][0],
): Promise<Commands[K][1]> {
  const app = typeof window === 'undefined' ? undefined : window.__TAURI_INTERNALS__;
  if (!app) throw new Error('This works in the Debrief app.');
  try {
    return (await app.invoke(command, args ?? {})) as Commands[K][1];
  } catch (error) {
    throw new Error(typeof error === 'string' ? error : 'The app didn’t answer. Restart it and try again.');
  }
}

/** The app's state, about once a second (or `everyMs`) while the page is visible. `refresh` asks again right away. */
export function useAppState(everyMs = 1000): { state: AppState | null; failed: string | null; refresh: () => void } {
  const app = useDesktopApp();
  const [state, setState] = useState<AppState | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!app) return;
    let live = true;
    let timer = 0;
    const tick = async () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        try {
          const next = await tellApp('app_state');
          if (!live) return;
          setState(next);
          setFailed(null);
        } catch (error) {
          if (!live) return;
          setFailed(error instanceof Error ? error.message : null);
        }
      }
      timer = window.setTimeout(() => void tick(), everyMs);
    };
    const onVisible = () => void tick();
    void tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [app, again, everyMs]);
  return { state, failed, refresh: () => setAgain((n) => n + 1) };
}

export function fmtBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${Math.round(bytes / 1e6)} MB`;
}
