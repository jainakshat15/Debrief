import { pgEnum, text, timestamp } from 'drizzle-orm/pg-core';
import { newId, type IdPrefix } from '../../lib/ids';

/**
 * Column helpers and enums shared by several domain files.
 * The database uses snake_case names (drizzle `casing: 'snake_case'`); TypeScript uses camelCase.
 * Schema files use relative imports so drizzle-kit can load them.
 */

/** Prefixed text primary key, generated in the app: `cls_01jd…`. */
export const idPk = (prefix: IdPrefix) =>
  text()
    .primaryKey()
    .$defaultFn(() => newId(prefix));

export const createdAt = () => timestamp({ withTimezone: true, mode: 'date' }).notNull().defaultNow();
export const updatedAt = () =>
  timestamp({ withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
export const timestamps = () => ({ createdAt: createdAt(), updatedAt: updatedAt() });
export const tstz = () => timestamp({ withTimezone: true, mode: 'date' });

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'mixed'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const difficultyEnum = pgEnum('difficulty', DIFFICULTIES);

/** Who a share/assignment targets: a whole batch or one student. */
export const AUDIENCE_KINDS = ['batch', 'student'] as const;
export type AudienceKind = (typeof AUDIENCE_KINDS)[number];
export const audienceKindEnum = pgEnum('audience_kind', AUDIENCE_KINDS);

export const MEETING_PLATFORMS = ['google_meet', 'zoom', 'teams', 'webex', 'other'] as const;
export type MeetingPlatform = (typeof MEETING_PLATFORMS)[number];
export const meetingPlatformEnum = pgEnum('meeting_platform', MEETING_PLATFORMS);

/** How a class gets recorded: a scheduled bot, a bot sent to a link now, an uploaded file, or our Chrome extension. */
export const RECORDING_SOURCES = ['bot', 'link', 'upload', 'extension'] as const;
export type RecordingSource = (typeof RECORDING_SOURCES)[number];
export const recordingSourceEnum = pgEnum('recording_source', RECORDING_SOURCES);

/** Who authored something generated or edited (AI vs teacher). */
export const AUTHOR_SOURCES = ['ai', 'teacher', 'student', 'system'] as const;
export type AuthorSource = (typeof AUTHOR_SOURCES)[number];
export const authorSourceEnum = pgEnum('author_source', AUTHOR_SOURCES);
