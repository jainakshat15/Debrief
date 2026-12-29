'use client';

import { Download, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { Avatar, Button, Card, CardBody, CardHeader, Chip, InfoTip } from '@/components/ui';
import { fmtMinutes } from '../format';
import { MediaPlayer, type PlayerMarker, type PlayerTopic } from './media-player';
import { PlayerProvider } from './player-context';
import { SpeakerLanes, type SpeakerLaneView } from './speaker-lanes';
import { TranscriptPanel, type TranscriptLine } from './transcript-panel';

export interface ReplaySpeaker {
  id: string;
  name: string;
  isHost: boolean;
  talkSec: number;
  presenceSec: number;
}

/**
 * Player + transcript side by side (stacked on handhelds): the Recording tab for teachers and students.
 * The player column is sticky on desktop so every timestamp seeks in place.
 */
export function RecordingReplay({
  src,
  mimeType,
  durationSec,
  lines,
  topics = [],
  markers = [],
  stageLabel,
  downloadUrl,
  driveUrl,
  notice,
  speakers = [],
  lanes = [],
  teacher,
  belowPlayer,
}: {
  lanes?: SpeakerLaneView[];
  src: string | null;
  mimeType: string | null;
  durationSec: number;
  lines: TranscriptLine[];
  topics?: PlayerTopic[];
  markers?: PlayerMarker[];
  stageLabel?: string;
  downloadUrl?: string | null;
  /** Opens the video in the teacher's Google Drive. */
  driveUrl?: string | undefined;
  /** Shown above the player (e.g. "Connect Google Drive again"). */
  notice?: ReactNode;
  speakers?: ReplaySpeaker[];
  teacher: boolean;
  belowPlayer?: ReactNode;
}) {
  const totalTalk = speakers.reduce((n, s) => n + s.talkSec, 0) || 1;
  const spoke = speakers.filter((s) => s.talkSec > 0);
  const silent = speakers.filter((s) => s.talkSec === 0 && !s.isHost);
  // Without speech-to-text there is no transcript: the player takes the whole width.
  const hasLines = lines.length > 0;
  return (
    <PlayerProvider durationSec={durationSec} hasMedia={!!src}>
      <div
        className={
          hasLines ? 'grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]' : 'grid max-w-[960px] gap-5'
        }
      >
        <div className={hasLines ? 'grid gap-4 lg:sticky lg:top-[calc(var(--topbar-h)+16px)]' : 'grid gap-4'}>
          {notice}
          {(src || hasLines) && <MediaPlayer
            src={src}
            mimeType={mimeType}
            segments={lines}
            topics={topics}
            markers={markers}
            {...(stageLabel ? { stageLabel } : {})}
            actions={
              teacher && downloadUrl ? (
                <Button asChild size="sm" variant="secondary" iconLeft={<Download />}>
                  <a href={downloadUrl} download>
                    Download
                  </a>
                </Button>
              ) : teacher && driveUrl ? (
                <Button asChild size="sm" variant="secondary" iconLeft={<ExternalLink />}>
                  <a href={driveUrl} target="_blank" rel="noreferrer">
                    Open in Google Drive
                  </a>
                </Button>
              ) : null
            }
          />}
          {teacher && spoke.length > 0 && (
            <div className="grid gap-2">
              <span className="eyebrow flex items-center gap-1">
                Who spoke
                <InfoTip label="Who spoke">Share of the talking time in this recording, from the speaker timeline.</InfoTip>
              </span>
              <div className="flex flex-wrap gap-2">
                {spoke.map((s) => (
                  <Chip key={s.id} icon={<Avatar name={s.name} size="xs" decorative />}>
                    {s.name.split(' ')[0]} · {Math.round((s.talkSec / totalTalk) * 100)}%
                  </Chip>
                ))}
              </div>
              {silent.length > 0 && (
                <span className="text-caption text-ink-3">
                  Joined but did not speak: {silent.map((s) => s.name.split(' ')[0]).join(', ')}
                </span>
              )}
            </div>
          )}
          {teacher && <SpeakerLanes lanes={lanes} durationSec={durationSec} />}
          {belowPlayer}
        </div>
        {hasLines && <Card>
          <CardHeader
            title="Transcript"
            description={`${lines.length} lines · ${fmtMinutes(durationSec)}`}
          />
          <CardBody>
            <TranscriptPanel lines={lines} topics={topics} copyable={teacher} />
          </CardBody>
        </Card>}
      </div>
    </PlayerProvider>
  );
}
