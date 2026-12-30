/**
 * Public UI entry of the recording feature, for the features that build on it (summaries, class_qa, attendance):
 * the shared player, transcript and live-status components. `index.ts` stays server-only (types and server
 * functions); import client components from here: `@/features/recording/ui`.
 */
export { PlayerProvider, usePlayer, useOptionalPlayer, type PlayerApi } from './components/player-context';
export {
  MediaPlayer,
  segmentIndexAt,
  topicIndexAt,
  type MediaPlayerProps,
  type PlayerMarker,
  type PlayerSegment,
  type PlayerTopic,
} from './components/media-player';
export { TranscriptPanel, type TranscriptLine } from './components/transcript-panel';
export { SpeakerLanes, type SpeakerLaneView } from './components/speaker-lanes';
export { AutoRefresh, LiveStatusCard, type LiveStage } from './components/live-status';
export { RecordingReplay, type ReplaySpeaker } from './components/recording-replay';
export { FeatureOff, platformLabel, tabErrorState, withSignIn } from './components/shared';
export { GetTools } from './components/get-tools';
export { fmtClock, fmtMinutes, parseClock, topicBg } from './format';
