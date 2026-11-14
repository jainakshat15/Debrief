/**
 * Client entry for other features' forms (components can't live in index.ts). Pair with `getSyllabusPickerData`
 * from `@/features/syllabus`, and render only when `syllabus` is effective.
 */
export {
  SubjectChapterPicker,
  TopicPicker,
  type PickerSubject,
  type SubjectChapterValue,
} from './components/pickers';
