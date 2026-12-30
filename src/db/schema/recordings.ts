import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { users } from './auth';
import { students } from './batches';
import { classes } from './classes';
import { organizations } from './orgs';
import { files } from './ops';
import { newId } from '../../lib/ids';
import { idPk, recordingSourceEnum, timestamps, tstz } from './_shared';

/** Feature `recording` (recordings, transcript_segments, participants) and `attendance` (attendance). */

export const RECORDING_STATUSES = [
  'pending',
  'joining',
  'waiting_room',
  'recording',
  'processing',
  'done',
  'failed',
  'deleted',
] as const;
export type RecordingStatus = (typeof RECORDING_STATUSES)[number];
export const recordingStatusEnum = pgEnum('recording_status', RECORDING_STATUSES);

export const ARTIFACT_STATUSES = ['pending', 'processing', 'done', 'failed'] as const;
export type ArtifactStatus = (typeof ARTIFACT_STATUSES)[number];
export const artifactStatusEnum = pgEnum('artifact_status', ARTIFACT_STATUSES);

export interface RecordingStatusChange {
  code: string;
  subCode: string | null;
  at: string;
}

export const recordings = pgTable(
  'recordings',
  {
    id: idPk('rec'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    source: recordingSourceEnum().notNull(),
    status: recordingStatusEnum().notNull().default('pending'),
    /** "recall" for bots, "upload" for uploaded files, "drive" for the class recorder (video in the teacher's Drive). */
    provider: text().notNull(),
    recallBotId: text(),
    recallRecordingId: text(),
    recallTranscriptId: text(),
    recallParticipantEventsId: text(),
    botName: text(),
    joinAt: tstz(),
    startedAt: tstz(),
    endedAt: tstz(),
    durationSec: integer(),
    /** Our stored copy of the media (uploads, or a copied Recall mp4). */
    mediaFileId: text().references(() => files.id, { onDelete: 'set null' }),
    /** Class recorder: the video in Google Drive, read with `driveOwnerId`'s connection (`drive_connections`). */
    driveFileId: text(),
    driveOwnerId: text().references(() => users.id, { onDelete: 'set null' }),
    driveMimeType: text(),
    driveSizeBytes: bigint({ mode: 'number' }),
    /** Id the class recorder gave this recording, so a repeated "finished" call never creates a second one. */
    clientId: text(),
    transcriptStatus: artifactStatusEnum().notNull().default('pending'),
    language: text(),
    failureCode: text(),
    failureMessage: text(),
    statusHistory: jsonb().$type<RecordingStatusChange[]>().notNull().default([]),
    /** Meeting link the bot was sent to (kept to detect reschedules / link changes). */
    meetingUrl: text(),
    /** Original file name of an uploaded recording. */
    sourceFilename: text(),
    /** Last time we reconciled with Recall (webhook or poll). */
    lastSyncedAt: tstz(),
    /** Media and transcript imported into our tables. */
    importedAt: tstz(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('recordings_recall_bot_uq').on(t.recallBotId),
    uniqueIndex('recordings_owner_client_uq').on(t.driveOwnerId, t.clientId),
    index('recordings_class_idx').on(t.classId),
    index('recordings_org_status_idx').on(t.orgId, t.status),
  ],
);

export const DRIVE_CONNECTION_STATUSES = ['active', 'revoked'] as const;
export type DriveConnectionStatus = (typeof DRIVE_CONNECTION_STATUSES)[number];

/**
 * A teacher's Google Drive, where the class recorder saves videos. One per person (not per workspace). Tokens are
 * encrypted (`@/lib/crypto`); the `drive.file` scope only covers files the app made and folders the teacher picked.
 */
export const driveConnections = pgTable('drive_connections', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  googleEmail: text(),
  refreshTokenEnc: text().notNull(),
  accessTokenEnc: text(),
  accessTokenExpiresAt: tstz(),
  folderId: text(),
  folderName: text(),
  /** `revoked`: Google refused the token; the teacher has to connect again. */
  status: text().$type<DriveConnectionStatus>().notNull().default('active'),
  ...timestamps(),
});

/** Browsers a teacher records from: tells the desktop app and the setup page that the class recorder is really in use. */
export const recorderInstalls = pgTable('recorder_installs', {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  version: text(),
  lastSeenAt: tstz().notNull(),
});

export const PARTICIPANT_ROLES = ['host', 'student', 'guest'] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];
export const participantRoleEnum = pgEnum('participant_role', PARTICIPANT_ROLES);

/** People seen in the meeting (from Recall participant data or derived from an upload's speakers). */
export const participants = pgTable(
  'participants',
  {
    id: idPk('prt'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    recordingId: text()
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    /** Recall participant id (unique within one meeting only) or a speaker label for uploads. */
    externalId: text().notNull(),
    name: text(),
    email: text(),
    isHost: boolean().notNull().default(false),
    role: participantRoleEnum().notNull().default('guest'),
    studentId: text().references(() => students.id, { onDelete: 'set null' }),
    userId: text().references(() => users.id, { onDelete: 'set null' }),
    platform: text(),
    /** How the participant was linked to a roster student: email, name (fuzzy) or confirmed by the teacher. */
    matchMethod: text().$type<'email' | 'name' | 'teacher'>(),
    /** 0..1 confidence of the automatic match; teacher confirmations are 1. */
    matchConfidence: real(),
    /** A fuzzy name match below the auto-accept threshold, waiting for the teacher to confirm. */
    suggestedStudentId: text().references(() => students.id, { onDelete: 'set null' }),
    firstJoinedAt: tstz(),
    lastLeftAt: tstz(),
    presenceSec: integer().notNull().default(0),
    talkSec: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('participants_recording_external_uq').on(t.recordingId, t.externalId),
    index('participants_class_idx').on(t.classId),
    index('participants_student_idx').on(t.studentId),
  ],
);

export const transcriptSegments = pgTable(
  'transcript_segments',
  {
    id: idPk('seg'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    recordingId: text()
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    seq: integer().notNull(),
    participantId: text().references(() => participants.id, { onDelete: 'set null' }),
    speakerName: text(),
    startSec: real().notNull(),
    endSec: real().notNull(),
    text: text().notNull(),
  },
  (t) => [
    uniqueIndex('transcript_segments_recording_seq_uq').on(t.recordingId, t.seq),
    index('transcript_segments_class_start_idx').on(t.classId, t.startSec),
  ],
);

/**
 * Who talked when: one row per speaking turn from Recall's speaker timeline (more precise than transcript lines,
 * which miss short or untranscribed speech). Recordings without a timeline (uploads, older imports) fall back to
 * the transcript segments. `spk_…` ids (no prefix in the platform id registry yet).
 */
export const speakerTurns = pgTable(
  'speaker_turns',
  {
    id: text()
      .primaryKey()
      .$defaultFn(() => `spk_${newId('seg').slice(4)}`),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    recordingId: text()
      .notNull()
      .references(() => recordings.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    participantId: text().references(() => participants.id, { onDelete: 'cascade' }),
    startSec: real().notNull(),
    endSec: real().notNull(),
  },
  (t) => [index('speaker_turns_recording_idx').on(t.recordingId, t.startSec)],
);

export const ATTENDANCE_STATUSES = ['present', 'late', 'absent', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const attendanceStatusEnum = pgEnum('attendance_status', ATTENDANCE_STATUSES);

export const ATTENDANCE_SOURCES = ['ai', 'teacher'] as const;
export const attendanceSourceEnum = pgEnum('attendance_source', ATTENDANCE_SOURCES);

export const attendance = pgTable(
  'attendance',
  {
    id: idPk('att'),
    orgId: text()
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    classId: text()
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    studentId: text()
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: attendanceStatusEnum().notNull(),
    source: attendanceSourceEnum().notNull().default('ai'),
    joinedAt: tstz(),
    minutes: integer().notNull().default(0),
    talkSec: integer().notNull().default(0),
    spoke: boolean().notNull().default(false),
    /** Left more than the threshold before the end of the class. */
    leftEarly: boolean().notNull().default(false),
    /** What the AI worked out (kept so "Undo my changes" can restore it). */
    aiStatus: attendanceStatusEnum().notNull().default('absent'),
    participantId: text().references(() => participants.id, { onDelete: 'set null' }),
    note: text(),
    overriddenById: text().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('attendance_class_student_uq').on(t.classId, t.studentId),
    index('attendance_student_idx').on(t.studentId),
  ],
);
