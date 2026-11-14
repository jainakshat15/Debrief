import 'server-only';
import { getTeacherContext, getTeacherContextFor, type TeacherContext } from '@/lib/context';

/**
 * Teacher context for a class tab: the class's workspace (`ClassTabProps.orgId`) when given, else the active one.
 * A class in an institute must be checked against the teacher's features *in that institute*.
 */
export async function teacherContextForTab(orgId: string | null | undefined): Promise<TeacherContext> {
  return orgId ? getTeacherContextFor(orgId) : getTeacherContext();
}
