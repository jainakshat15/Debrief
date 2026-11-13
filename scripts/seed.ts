/**
 * Demo data close to the prototype: platform admin, BrightPath Academy (owner + 2 teachers), an independent teacher
 * with a personal workspace, students across batches, a syllabus, and classes in different states. Then every
 * module's own seed (src/features/<key>/seed.ts) runs with the created world.
 *
 *   npm run db:seed              # on an empty database
 *   npm run db:seed -- --reset   # wipe all tables first (refused in production)
 *
 * With PGlite, stop `npm run dev` first (one process per data directory).
 */
import { parseArgs } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { featureSeeds } from '@/features/seeds';
import {
  aiTiers,
  batchSubjects,
  chapters,
  classBatches,
  classes,
  organizations,
  platformFeatures,
  pricingSettings,
  subjects,
  teacherProfiles,
  topics,
  type ClassStatus,
  type MeetingPlatform,
  type RecordingSource,
} from '@/db/schema';
import { DEFAULT_AI_TIERS } from '@/lib/ai/tiers';
import { DEFAULT_PRICING_SETTINGS } from '@/lib/billing/pricing';
import { closeDb, getDb, migrateDb, type Db } from '@/lib/db';
import { addDays, fromZonedDateTime, toDateKey } from '@/lib/dates';
import { EnvError, getEnv } from '@/lib/env';
import { FEATURE_CATALOG } from '@/lib/features/catalog';
import { FEATURE_KEYS, type FeatureKey } from '@/lib/features/keys';
import type {
  SeedBatch,
  SeedClass,
  SeedStudent,
  SeedSubject,
  SeedTeacher,
  SeedWorld,
} from '@/lib/seed/types';
import {
  addMember,
  createBatch,
  createInstitute,
  createUserRecord,
  enrollStudent,
  ensureTeacher,
  getUsersByEmail,
  setTeacherFeatures,
  upsertRosterStudent,
} from '@/lib/tenancy';

export const DEMO_PASSWORD = 'Debrief!2026';
const TZ = 'Asia/Kolkata';

const TEACHERS: {
  key: SeedTeacher['key'];
  name: string;
  email: string;
  tier: string;
  title: string;
  subject: string;
  features: readonly FeatureKey[];
}[] = [
  {
    key: 'priya',
    name: 'Priya Sharma',
    email: 'priya.sharma@brightpath.example',
    tier: 'premium',
    title: 'Lead instructor, DSA',
    subject: 'Data Structures & Algorithms',
    features: FEATURE_KEYS,
  },
  {
    key: 'rahul',
    name: 'Rahul Mehta',
    email: 'rahul.mehta@brightpath.example',
    tier: 'standard',
    title: 'Physics faculty (JEE)',
    subject: 'Physics',
    features: [
      'scheduling',
      'syllabus',
      'recording',
      'attendance',
      'summaries',
      'content_library',
      'quizzes',
      'difficulty',
      'student_portal',
      'notifications',
    ],
  },
  {
    key: 'fatima',
    name: 'Fatima Shaikh',
    email: 'fatima.shaikh@brightpath.example',
    tier: 'economy',
    title: 'Interview coach',
    subject: 'Interview preparation',
    features: ['scheduling', 'assignments', 'messaging', 'student_portal', 'dashboard'],
  },
  {
    key: 'elena',
    name: 'Elena Brooks',
    email: 'elena.brooks@example.com',
    tier: 'standard',
    title: 'English teacher',
    subject: 'English',
    features: FEATURE_KEYS,
  },
];

/** [key, name, email, hasAccount, workspace] — workspace 'bp' = BrightPath, 'elena' = Elena's personal workspace. */
const STUDENTS: [string, string, string, boolean, 'bp' | 'elena'][] = [
  ['aarav', 'Aarav Patel', 'aarav.patel@student.example', true, 'bp'],
  ['sneha', 'Sneha Iyer', 'sneha.iyer@student.example', true, 'bp'],
  ['kabir', 'Kabir Singh', 'kabir.singh@student.example', true, 'bp'],
  ['rohan', 'Rohan Gupta', 'rohan.gupta@student.example', false, 'bp'],
  ['diya', 'Diya Menon', 'diya.menon@student.example', false, 'bp'],
  ['vikram', 'Vikram Rao', 'vikram.rao@student.example', false, 'bp'],
  ['ishaan', 'Ishaan Verma', 'ishaan.verma@student.example', false, 'bp'],
  ['ananya', 'Ananya Rao', 'ananya.rao@student.example', false, 'bp'],
  ['zoya', 'Zoya Khan', 'zoya.khan@student.example', false, 'bp'],
  ['karan', 'Karan Malhotra', 'karan.malhotra@student.example', false, 'bp'],
  ['riya', 'Riya Desai', 'riya.desai@student.example', true, 'elena'],
  ['arjun', 'Arjun Nair', 'arjun.nair@student.example', false, 'elena'],
  ['tara', 'Tara Fernandes', 'tara.fernandes@student.example', false, 'elena'],
  ['neil', 'Neil Joshi', 'neil.joshi@student.example', false, 'elena'],
];

const BATCHES: {
  key: string;
  name: string;
  teacher: SeedTeacher['key'];
  workspace: 'bp' | 'elena';
  kind: 'cohort' | 'group';
  size: number | null;
  color: 'accent' | 'blue' | 'violet' | 'amber' | 'red';
  students: string[];
}[] = [
  {
    key: 'dsa7',
    name: 'DSA Batch 7',
    teacher: 'priya',
    workspace: 'bp',
    kind: 'cohort',
    size: 40,
    color: 'accent',
    students: ['aarav', 'sneha', 'kabir', 'rohan', 'diya', 'vikram', 'ishaan', 'ananya'],
  },
  {
    key: 'jee-b3',
    name: 'JEE Physics B3',
    teacher: 'rahul',
    workspace: 'bp',
    kind: 'cohort',
    size: 35,
    color: 'blue',
    students: ['kabir', 'zoya', 'karan', 'ishaan'],
  },
  {
    key: 'support',
    name: 'Needs support',
    teacher: 'priya',
    workspace: 'bp',
    kind: 'group',
    size: null,
    color: 'amber',
    students: ['rohan', 'diya'],
  },
  {
    key: 'interview',
    name: 'Interview Prep',
    teacher: 'fatima',
    workspace: 'bp',
    kind: 'cohort',
    size: 20,
    color: 'violet',
    students: ['aarav', 'sneha', 'ananya'],
  },
  {
    key: 'g10a',
    name: 'Grade 10-A',
    teacher: 'elena',
    workspace: 'elena',
    kind: 'cohort',
    size: 24,
    color: 'red',
    students: ['riya', 'arjun', 'tara', 'neil'],
  },
];

const SYLLABUS: {
  key: string;
  name: string;
  owner: SeedTeacher['key'];
  workspace: 'bp' | 'elena';
  batches: string[];
  chapters: [string, string, string[]][];
}[] = [
  {
    key: 'dsa',
    name: 'Data Structures & Algorithms',
    owner: 'priya',
    workspace: 'bp',
    batches: ['dsa7', 'support'],
    chapters: [
      [
        'trees',
        'Trees & Recursion',
        ['Binary trees', 'Tree traversals', 'Recursion basics', 'BST operations'],
      ],
      [
        'graphs',
        'Graphs',
        [
          'Graph representation',
          'BFS and the visited set',
          'DFS and its uses',
          'Dijkstra shortest path',
          'Bellman-Ford and negative cycles',
          'Topological sort',
          'Graph practice',
        ],
      ],
      ['dp', 'Dynamic Programming', ['Memoization', 'Tabulation', '0/1 Knapsack', 'LCS']],
    ],
  },
  {
    key: 'physics',
    name: 'Physics · Mechanics',
    owner: 'rahul',
    workspace: 'bp',
    batches: ['jee-b3'],
    chapters: [
      [
        'rotation',
        'Rotational Motion',
        ['Torque', 'Moment of inertia', 'Rolling without slipping', 'Angular momentum'],
      ],
      ['gravitation', 'Gravitation', ['Kepler laws', 'Orbital velocity']],
    ],
  },
  {
    key: 'english',
    name: 'English',
    owner: 'elena',
    workspace: 'elena',
    batches: ['g10a'],
    chapters: [
      [
        'argument',
        'Argumentative Writing',
        ['Clear claim', 'Strong evidence', 'Counterarguments', 'Openings and hooks'],
      ],
    ],
  },
];

interface ClassSpec {
  key: string;
  title: string;
  teacher: SeedTeacher['key'];
  workspace: 'bp' | 'elena';
  batches: string[];
  /** Days from today (negative = past) and local time. */
  day: number;
  time: string;
  durationMin: number;
  status: ClassStatus;
  source: RecordingSource | null;
  platform: MeetingPlatform;
  subject: string;
  chapter: string;
  topics: string[];
}

const CLASSES: ClassSpec[] = [
  {
    key: 'trees-1',
    title: 'Trees I: Binary trees & BSTs',
    teacher: 'priya',
    workspace: 'bp',
    batches: ['dsa7'],
    day: -14,
    time: '18:00',
    durationMin: 60,
    status: 'ready',
    source: 'bot',
    platform: 'google_meet',
    subject: 'dsa',
    chapter: 'trees',
    topics: ['Binary trees', 'BST operations'],
  },
  {
    key: 'graphs-1',
    title: 'Graphs Deep-Dive: BFS, DFS & Dijkstra',
    teacher: 'priya',
    workspace: 'bp',
    batches: ['dsa7'],
    day: -3,
    time: '18:00',
    durationMin: 52,
    status: 'ready',
    source: 'link',
    platform: 'google_meet',
    subject: 'dsa',
    chapter: 'graphs',
    topics: ['BFS and the visited set', 'DFS and its uses', 'Dijkstra shortest path'],
  },
  {
    key: 'doubt-graphs',
    title: 'Doubt session: graph traversals',
    teacher: 'priya',
    workspace: 'bp',
    batches: ['dsa7', 'support'],
    day: -1,
    time: '19:00',
    durationMin: 40,
    status: 'needs_review',
    source: 'bot',
    platform: 'google_meet',
    subject: 'dsa',
    chapter: 'graphs',
    topics: ['BFS and the visited set', 'DFS and its uses'],
  },
  {
    key: 'dijkstra-clinic',
    title: 'Dijkstra practice clinic',
    teacher: 'priya',
    workspace: 'bp',
    batches: ['dsa7'],
    day: 0,
    time: '20:00',
    durationMin: 45,
    status: 'scheduled',
    source: 'bot',
    platform: 'google_meet',
    subject: 'dsa',
    chapter: 'graphs',
    topics: ['Dijkstra shortest path'],
  },
  {
    key: 'graphs-2',
    title: 'Graphs II: Bellman-Ford & Negative Cycles',
    teacher: 'priya',
    workspace: 'bp',
    batches: ['dsa7'],
    day: 3,
    time: '18:00',
    durationMin: 60,
    status: 'scheduled',
    source: 'bot',
    platform: 'google_meet',
    subject: 'dsa',
    chapter: 'graphs',
    topics: ['Bellman-Ford and negative cycles'],
  },
  {
    key: 'rotation-1',
    title: 'Rotational motion: torque and moment of inertia',
    teacher: 'rahul',
    workspace: 'bp',
    batches: ['jee-b3'],
    day: -1,
    time: '17:00',
    durationMin: 75,
    status: 'processing',
    source: 'bot',
    platform: 'zoom',
    subject: 'physics',
    chapter: 'rotation',
    topics: ['Torque', 'Moment of inertia'],
  },
  {
    key: 'mock-interview',
    title: 'Mock interview: explain a graph problem out loud',
    teacher: 'fatima',
    workspace: 'bp',
    batches: ['interview'],
    day: -2,
    time: '16:00',
    durationMin: 45,
    status: 'cancelled',
    source: null,
    platform: 'teams',
    subject: 'dsa',
    chapter: 'graphs',
    topics: [],
  },
  {
    key: 'essay-1',
    title: 'Persuasive writing: claims and evidence',
    teacher: 'elena',
    workspace: 'elena',
    batches: ['g10a'],
    day: -5,
    time: '10:00',
    durationMin: 50,
    status: 'ready',
    source: 'upload',
    platform: 'other',
    subject: 'english',
    chapter: 'argument',
    topics: ['Clear claim', 'Strong evidence'],
  },
];

function meetingUrl(platform: MeetingPlatform, n: number): string | null {
  switch (platform) {
    case 'google_meet':
      return `https://meet.google.com/abc-${String(1000 + n).slice(-4)}-xyz`;
    case 'zoom':
      return `https://us02web.zoom.us/j/8${String(100000000 + n)}`;
    case 'teams':
      return `https://teams.microsoft.com/l/meetup-join/19%3ameeting_demo${n}%40thread.v2/0`;
    default:
      return null;
  }
}

async function resetDatabase(db: Db): Promise<void> {
  if (getEnv().isProd) throw new Error('Refusing to reset a production database.');
  await db.execute(sql`
    do $$ declare r record; begin
      for r in (select tablename from pg_tables where schemaname = 'public') loop
        execute 'truncate table ' || quote_ident(r.tablename) || ' restart identity cascade';
      end loop;
    end $$;`);
}

async function seedPlatform(db: Db, adminId: string): Promise<void> {
  await db
    .insert(platformFeatures)
    .values(
      FEATURE_KEYS.map((key) => ({
        key,
        status: 'on' as const,
        monthlyPricePaise: FEATURE_CATALOG[key].defaultPricePaise,
        updatedById: adminId,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(aiTiers)
    .values(
      DEFAULT_AI_TIERS.map((t) => ({
        key: t.key,
        label: t.label,
        description: t.description,
        rank: t.rank,
        chatModel: t.models.chat,
        generateModel: t.models.generate,
        longContextModel: t.models.long_context,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(pricingSettings)
    .values({
      id: 'default',
      baseFeePaise: DEFAULT_PRICING_SETTINGS.baseFeePaise,
      taxRateBps: 0,
      updatedById: adminId,
    })
    .onConflictDoNothing();
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { reset: { type: 'boolean', default: false } }, strict: true });
  const env = getEnv();
  await migrateDb();
  const db = getDb();
  if (values.reset) await resetDatabase(db);

  const [already] = await getUsersByEmail(['admin@debrief.local']);
  if (already) {
    console.log('The database already has demo data. Run `npm run db:seed -- --reset` to start over.');
    await closeDb();
    return;
  }

  const now = new Date();
  const log = (m: string) => console.log(`  · ${m}`);
  console.log('Seeding demo data…');

  // ---- platform admin + switches
  const admin = await createUserRecord({
    name: 'Debrief Admin',
    email: 'admin@debrief.local',
    password: DEMO_PASSWORD,
    platformRole: 'admin',
  });
  await seedPlatform(db, admin.id);
  log('platform features (all on), AI tiers, pricing');

  // ---- teachers with personal workspaces
  const teachers: SeedTeacher[] = [];
  for (const t of TEACHERS) {
    const user = await createUserRecord({ name: t.name, email: t.email, password: DEMO_PASSWORD });
    const { orgId } = await ensureTeacher(user.id);
    await setTeacherFeatures(user.id, t.features);
    await db
      .update(teacherProfiles)
      .set({ aiTier: t.tier, title: t.title, subjectLabel: t.subject, onboardedAt: now })
      .where(eq(teacherProfiles.userId, user.id));
    teachers.push({ key: t.key, userId: user.id, name: t.name, email: t.email, personalOrgId: orgId });
  }
  const teacher = (key: SeedTeacher['key']) => {
    const found = teachers.find((t) => t.key === key);
    if (!found) throw new Error(`seed: unknown teacher ${key}`);
    return found;
  };
  log(`${teachers.length} teachers with personal workspaces`);

  // ---- BrightPath Academy
  const priya = teacher('priya');
  const institute = await createInstitute({
    name: 'BrightPath Academy',
    slug: 'brightpath-academy',
    ownerId: priya.userId,
    brandColor: '#0f766e',
  });
  await db
    .update(organizations)
    .set({
      settings: {
        botName: 'BrightPath Notetaker',
        kind: 'Coaching institute',
        language: 'English',
        retentionDays: 180,
      },
    })
    .where(eq(organizations.id, institute.orgId));
  for (const key of ['priya', 'rahul', 'fatima'] as const)
    await addMember(institute.orgId, teacher(key).userId, 'teacher');
  await addMember(institute.orgId, teacher('rahul').userId, 'admin');
  log('BrightPath Academy (owner Priya; teachers Priya, Rahul, Fatima; Rahul is an admin)');

  const orgOf = (w: 'bp' | 'elena') => (w === 'bp' ? institute.orgId : teacher('elena').personalOrgId);

  // ---- students (rosters, some with accounts)
  const students: SeedStudent[] = [];
  for (const [key, name, email, hasAccount, workspace] of STUDENTS) {
    const user = hasAccount ? await createUserRecord({ name, email, password: DEMO_PASSWORD }) : null;
    const orgId = orgOf(workspace);
    const { studentId } = await upsertRosterStudent({
      orgId,
      name,
      email,
      userId: user?.id ?? null,
      addedVia: hasAccount ? 'invite' : 'import',
    });
    students.push({ key, name, email, userId: user?.id ?? null, rosterIds: { [orgId]: studentId } });
  }
  log(`${students.length} students (${students.filter((s) => s.userId).length} with accounts)`);

  // ---- batches + enrollments
  const batches: SeedBatch[] = [];
  for (const b of BATCHES) {
    const orgId = orgOf(b.workspace);
    const t = teacher(b.teacher);
    const { batchId } = await createBatch({
      orgId,
      name: b.name,
      teacherId: t.userId,
      kind: b.kind,
      expectedSize: b.size,
      color: b.color,
    });
    for (const sk of b.students) {
      const s = students.find((x) => x.key === sk);
      const studentId = s?.rosterIds[orgId];
      if (!studentId) throw new Error(`seed: student ${sk} not on roster of ${b.name}`);
      await enrollStudent({ batchId, studentId });
    }
    batches.push({ key: b.key, batchId, orgId, name: b.name, teacherId: t.userId, studentKeys: b.students });
  }
  log(`${batches.length} batches`);

  // ---- syllabus
  const seededSubjects: SeedSubject[] = [];
  for (const s of SYLLABUS) {
    const orgId = orgOf(s.workspace);
    const owner = teacher(s.owner);
    const [subject] = await db
      .insert(subjects)
      .values({ orgId, ownerId: owner.userId, name: s.name })
      .returning({ id: subjects.id });
    if (!subject) throw new Error('seed: subject insert failed');
    const seededChapters: SeedSubject['chapters'] = [];
    for (const [ci, [ckey, cname, topicNames]] of s.chapters.entries()) {
      const [chapter] = await db
        .insert(chapters)
        .values({ orgId, subjectId: subject.id, name: cname, position: ci })
        .returning({ id: chapters.id });
      if (!chapter) throw new Error('seed: chapter insert failed');
      const rows = await db
        .insert(topics)
        .values(
          topicNames.map((name, ti) => ({
            orgId,
            subjectId: subject.id,
            chapterId: chapter.id,
            name,
            position: ti,
          })),
        )
        .returning({ id: topics.id, name: topics.name });
      seededChapters.push({
        key: ckey,
        chapterId: chapter.id,
        name: cname,
        topics: rows.map((r) => ({
          key: r.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          topicId: r.id,
          name: r.name,
        })),
      });
    }
    for (const bk of s.batches) {
      const b = batches.find((x) => x.key === bk);
      if (b) await db.insert(batchSubjects).values({ batchId: b.batchId, subjectId: subject.id, orgId });
    }
    seededSubjects.push({
      key: s.key,
      subjectId: subject.id,
      orgId,
      ownerId: owner.userId,
      name: s.name,
      chapters: seededChapters,
    });
  }
  log(`${seededSubjects.length} subjects with chapters and topics`);

  // ---- classes in different states
  const seededClasses: SeedClass[] = [];
  for (const [i, c] of CLASSES.entries()) {
    const orgId = orgOf(c.workspace);
    const t = teacher(c.teacher);
    const subject = seededSubjects.find((s) => s.key === c.subject);
    const chapter = subject?.chapters.find((ch) => ch.key === c.chapter);
    const startsAt = fromZonedDateTime(toDateKey(addDays(now, c.day), TZ), c.time, TZ);
    const done = c.status === 'ready' || c.status === 'needs_review' || c.status === 'processing';
    const [row] = await db
      .insert(classes)
      .values({
        orgId,
        teacherId: t.userId,
        title: c.title,
        status: c.status,
        startsAt,
        durationMin: c.durationMin,
        endedAt: done ? new Date(startsAt.getTime() + c.durationMin * 60_000) : null,
        meetingUrl: c.source === 'upload' ? null : meetingUrl(c.platform, i),
        meetingPlatform: c.source === 'upload' ? null : c.platform,
        recordingSource: c.source,
        subjectId: subject?.subjectId ?? null,
        chapterId: chapter?.chapterId ?? null,
        plannedTopicIds:
          chapter?.topics.filter((tp) => c.topics.includes(tp.name)).map((tp) => tp.topicId) ?? [],
        cancelledAt: c.status === 'cancelled' ? addDays(startsAt, -1) : null,
        reviewedAt:
          c.status === 'ready' ? new Date(startsAt.getTime() + (c.durationMin + 30) * 60_000) : null,
        sections:
          c.status === 'ready'
            ? { summary: true, recording: true, todos: true, content: true, qa: true }
            : null,
        reviewMode: c.status === 'ready' ? 'check' : null,
      })
      .returning({ id: classes.id });
    if (!row) throw new Error('seed: class insert failed');
    for (const bk of c.batches) {
      const b = batches.find((x) => x.key === bk);
      if (b) await db.insert(classBatches).values({ classId: row.id, batchId: b.batchId, orgId });
    }
    seededClasses.push({
      key: c.key,
      classId: row.id,
      orgId,
      teacherId: t.userId,
      title: c.title,
      status: c.status,
      startsAt,
      batchKeys: c.batches,
    });
  }
  log(`${seededClasses.length} classes (ready, needs review, processing, scheduled, cancelled)`);

  // ---- feature seeds
  const world: SeedWorld = {
    now,
    admin: { userId: admin.id, email: admin.email },
    institute: {
      orgId: institute.orgId,
      slug: institute.slug,
      name: 'BrightPath Academy',
      ownerId: priya.userId,
    },
    teachers,
    students,
    batches,
    subjects: seededSubjects,
    classes: seededClasses,
  };
  for (const { module, seed } of featureSeeds) {
    await seed({ db, world, log: (m) => log(`[${module}] ${m}`) });
  }

  console.log(`\nDone (${env.db.kind}). Demo accounts — password for all: ${DEMO_PASSWORD}`);
  console.table([
    { role: 'Platform admin', email: 'admin@debrief.local' },
    ...TEACHERS.map((t) => ({
      role:
        t.key === 'priya'
          ? 'Institute owner + teacher'
          : t.key === 'elena'
            ? 'Independent teacher'
            : 'Institute teacher',
      email: t.email,
    })),
    ...STUDENTS.filter((s) => s[3]).map((s) => ({ role: 'Student', email: s[2] })),
  ]);
  await closeDb();
}

main().catch(async (error: unknown) => {
  console.error(error instanceof EnvError ? error.message : error);
  await closeDb().catch(() => undefined);
  process.exit(1);
});
