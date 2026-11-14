'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';

/**
 * Shared playback state for one recording: the player, transcript, topic cards and markers all read the current
 * time from here and call `seek(t, play)` — the one entry point every timestamp uses.
 * With a real media file the <video> element is the clock; without one (fake provider, media expired) a simulated
 * clock plays the transcript as captions.
 */
export interface PlayerApi {
  time: number;
  playing: boolean;
  duration: number;
  speed: number;
  hasMedia: boolean;
  speeds: readonly number[];
  seek: (t: number, play?: boolean) => void;
  setPlaying: (playing: boolean) => void;
  toggle: () => void;
  cycleSpeed: () => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Called by the <video> element. */
  onVideoTime: (t: number) => void;
  onVideoPlaying: (playing: boolean) => void;
  onVideoDuration: (d: number) => void;
}

const PlayerContext = createContext<PlayerApi | null>(null);

const VIDEO_SPEEDS = [1, 1.25, 1.5, 2] as const;
const SIM_SPEEDS = [1, 2, 8, 16] as const;

export function PlayerProvider({
  durationSec,
  hasMedia,
  children,
}: {
  durationSec: number;
  hasMedia: boolean;
  children: ReactNode;
}) {
  const [time, setTime] = useState(0);
  const [playing, setPlayingState] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(hasMedia ? 0 : 2);
  const [mediaDuration, setMediaDuration] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timeRef = useRef(0);
  const speeds = hasMedia ? VIDEO_SPEEDS : SIM_SPEEDS;
  const speed = speeds[speedIndex] ?? 1;
  const duration = Math.max(1, mediaDuration ?? durationSec);

  const setPlaying = useCallback(
    (next: boolean) => {
      const video = videoRef.current;
      if (hasMedia && video) {
        if (next) void video.play().catch(() => setPlayingState(false));
        else video.pause();
        return;
      }
      if (next && timeRef.current >= duration) {
        timeRef.current = 0;
        setTime(0);
      }
      setPlayingState(next);
    },
    [hasMedia, duration],
  );

  const seek = useCallback(
    (t: number, play = false) => {
      const clamped = Math.max(0, Math.min(duration, t));
      timeRef.current = clamped;
      setTime(clamped);
      const video = videoRef.current;
      if (hasMedia && video) video.currentTime = clamped;
      if (play) setPlaying(true);
    },
    [duration, hasMedia, setPlaying],
  );

  // Simulated clock (no media file).
  useEffect(() => {
    if (hasMedia || !playing) return;
    const id = window.setInterval(() => {
      const next = Math.min(duration, timeRef.current + speed * 0.25);
      timeRef.current = next;
      setTime(next);
      if (next >= duration) setPlayingState(false);
    }, 250);
    return () => window.clearInterval(id);
  }, [hasMedia, playing, speed, duration]);

  useEffect(() => {
    const video = videoRef.current;
    if (hasMedia && video) video.playbackRate = speed;
  }, [hasMedia, speed]);

  const api = useMemo<PlayerApi>(
    () => ({
      time,
      playing,
      duration,
      speed,
      hasMedia,
      speeds,
      seek,
      setPlaying,
      toggle: () => setPlaying(!playing),
      cycleSpeed: () => setSpeedIndex((i) => (i + 1) % speeds.length),
      videoRef,
      onVideoTime: (t) => {
        timeRef.current = t;
        setTime(t);
      },
      onVideoPlaying: setPlayingState,
      onVideoDuration: (d) => {
        if (Number.isFinite(d) && d > 0) setMediaDuration(d);
      },
    }),
    [time, playing, duration, speed, hasMedia, speeds, seek, setPlaying],
  );

  return <PlayerContext value={api}>{children}</PlayerContext>;
}

export function usePlayer(): PlayerApi {
  const api = useContext(PlayerContext);
  if (!api) throw new Error('usePlayer must be used inside <PlayerProvider>');
  return api;
}

/** Same as usePlayer but returns null outside a provider (topic cards without a recording). */
export function useOptionalPlayer(): PlayerApi | null {
  return useContext(PlayerContext);
}
