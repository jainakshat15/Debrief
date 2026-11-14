import 'server-only';

/**
 * Public API of content_library (server). Other features may import only from here (and must list this feature in
 * manifest.dependsOn or check isEnabled() first). Client code imports `./lib/content-types` instead.
 */
export { manifest } from './manifest';
export {
  createItem,
  getOwnedItem,
  listLibrary,
  loadSyllabusTree,
  teacherClasses,
  type ClassOption,
  type ContentItemRow,
  type LibraryRow,
  type SyllabusTree,
} from './server/items';
export { resolveAudience, teacherBatches, type ShareTarget, type TeacherBatch } from './server/audience';
export {
  getStudentItem,
  listStudentContent,
  loadStudentItems,
  type StudentItem,
  type StudentShare,
} from './server/student';
export { shareItems } from './server/shares';
export { CONTENT_TYPE_META, visibleTypes, type ContentTypeMeta } from './lib/content-types';
