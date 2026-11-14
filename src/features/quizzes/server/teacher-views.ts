import 'server-only';
import type { TeacherContext } from '@/lib/context';
import { loadSyllabusTree, teacherClasses } from '@/features/content_library';
import type { BuilderClass, BuilderSyllabus } from '../components/quiz-builder';
import { quizSettingsSchema } from '../schemas';

/** Data the quiz builder needs besides the quiz itself: the teacher's syllabus tree and classes (serializable). */
export async function builderLookups(
  ctx: TeacherContext,
): Promise<{ syllabus: BuilderSyllabus; classes: BuilderClass[] }> {
  const [syllabus, classes] = await Promise.all([loadSyllabusTree(ctx), teacherClasses(ctx)]);
  return {
    syllabus,
    classes: classes.map((c) => ({
      id: c.id,
      title: c.title,
      subjectId: c.subjectId,
      chapterId: c.chapterId,
      topicIds: c.topicIds,
    })),
  };
}

/** Settings for a brand-new quiz (schema defaults). */
export function defaultSettings() {
  return quizSettingsSchema.parse({});
}
