import {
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
    /** "recall" for bots, "upload" for uploaded files. */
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
    transcriptStatus: artifactStatusEnum().notNull().default('pending'),
    language: text(),
    failureCode: text(),
    failureMessage: text(),
    statusHistory: jsonb().$type<RecordingStatusChange[]>().notNull().default([]),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('recordings_recall_bot_uq').on(t.recallBotId),
    index('recordings_class_idx').on(t.classId),
    index('recordings_org_status_idx').on(t.orgId, t.status),
  ],
);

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
    note: text(),
    overriddenById: text().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('attendance_class_student_uq').on(t.classId, t.studentId),
    index('attendance_student_idx').on(t.studentId),
  ],
);
