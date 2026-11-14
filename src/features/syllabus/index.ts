/**
 * Public API of `syllabus`. Types and server functions only.
 *
 * Pickers for other features: load the data on the server with `getSyllabusPickerData(ctx)` and render the client
 * components from `@/features/syllabus/pickers` (`SubjectChapterPicker`, `TopicPicker`), passing that data in.
 */
export { manifest } from './manifest';
export {
  batchCoverage,
  classTopicOutline,
  createSubject,
  getSyllabusPickerData,
  getSyllabusTree,
  proposeSyllabusImport,
  saveOutline,
  type BatchCoverage,
  type CoverageState,
  type ImportProposal,
  type SyllabusChapter,
  type SyllabusPickerData,
  type SyllabusSubject,
  type SyllabusTopic,
  type SyllabusTree,
} from './server/service';
export { diffOutline, mergeOutline, type OutlineChapter, type OutlineDiff } from './lib/outline';
