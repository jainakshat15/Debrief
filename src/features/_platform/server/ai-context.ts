import 'server-only';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { memberships, organizations, teacherProfiles } from '@/db/schema';
import { audit } from '@/lib/audit';
import type { TeacherContext } from '@/lib/context';
import { getDb, withTransaction } from '@/lib/db';
import { forbidden } from '@/lib/errors';
import { ensureTeacher } from '@/lib/tenancy';

/**
 * The AI context layers the AI reads before writing for a class (see summaries `promptContext`): the institution
 * brief (platform admin), notes for all teachers of the workspace (owners/admins), the teacher's own context, tone,
 * language and emphasis, and per class its own layer.
 */
export interface AiContextLayers {
  institutionBrief: string | null;
  orgNotes: string | null;
  canEditOrgNotes: boolean;
  /** Other teachers in the workspace who share the workspace layers. */
  sharedWith: number;
  mine: { context: string; style: string[]; tone: string; language: string; emphasis: string[] };
}

export async function loadAiContext(
  ctx: Pick<TeacherContext, 'userId' | 'orgId' | 'isOrgAdmin'>,
): Promise<AiContextLayers> {
  const db = getDb();
  const [[org], [profile], teachers] = await Promise.all([
    db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, ctx.orgId)).limit(1),
    db
      .select({
        aiContext: teacherProfiles.aiContext,
        style: teacherProfiles.teachingStyle,
        tone: teacherProfiles.tone,
        language: teacherProfiles.language,
        emphasis: teacherProfiles.emphasis,
      })
      .from(teacherProfiles)
      .where(eq(teacherProfiles.userId, ctx.userId))
      .limit(1),
    db
      .selectDistinct({ userId: memberships.userId })
      .from(memberships)
      .where(
        and(
          eq(memberships.orgId, ctx.orgId),
          eq(memberships.status, 'active'),
          inArray(memberships.role, ['owner', 'admin', 'teacher']),
          ne(memberships.userId, ctx.userId),
        ),
      ),
  ]);
  const sharedWith = teachers.length;
  return {
    institutionBrief: org?.settings.platformContext?.trim() || null,
    orgNotes: org?.settings.orgContext?.trim() || null,
    canEditOrgNotes: ctx.isOrgAdmin,
    sharedWith,
    mine: {
      context: profile?.aiContext ?? '',
      style: profile?.style ?? [],
      tone: profile?.tone ?? 'Encouraging',
      language: profile?.language ?? 'English',
      emphasis: profile?.emphasis ?? [],
    },
  };
}

export interface SaveAiContextInput {
  context?: string;
  style: string[];
  tone: string;
  language: string;
  emphasis: string[];
  /** Workspace notes for all teachers; only owners/admins may change them. `undefined` leaves them as they are. */
  orgNotes?: string;
}

export async function saveAiContext(
  ctx: Pick<TeacherContext, 'userId' | 'orgId' | 'isOrgAdmin'>,
  input: SaveAiContextInput,
): Promise<void> {
  if (input.orgNotes !== undefined && !ctx.isOrgAdmin) {
    throw forbidden('Only the workspace owner or an admin can change notes for all teachers.');
  }
  await ensureTeacher(ctx.userId);
  await withTransaction(async (tx) => {
    await tx
      .update(teacherProfiles)
      .set({
        aiContext: input.context?.trim() || null,
        teachingStyle: [...new Set(input.style.map((e) => e.trim()).filter(Boolean))],
        tone: input.tone,
        language: input.language.trim() || 'English',
        emphasis: [...new Set(input.emphasis.map((e) => e.trim()).filter(Boolean))],
      })
      .where(eq(teacherProfiles.userId, ctx.userId));
    if (input.orgNotes !== undefined) {
      const [org] = await tx
        .select({ settings: organizations.settings })
        .from(organizations)
        .where(eq(organizations.id, ctx.orgId))
        .limit(1);
      const notes = input.orgNotes.trim();
      const { orgContext: _old, ...rest } = org?.settings ?? {};
      await tx
        .update(organizations)
        .set({ settings: notes ? { ...rest, orgContext: notes } : rest })
        .where(eq(organizations.id, ctx.orgId));
    }
  });
  await audit(
    { userId: ctx.userId, orgId: ctx.orgId },
    'teacher.ai_context_saved',
    { type: 'user', id: ctx.userId },
    { orgNotes: input.orgNotes !== undefined },
  );
}
