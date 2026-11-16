/**
 * Client components other features may render (the platform is always on, so no gating is needed). The Students page
 * (`student_insights`) uses the roster controls to add, import, move and invite students.
 */
export {
  AddStudentDialog,
  AddToBatchButton,
  BulkBatchActions,
  EditBatchButton,
  ImportStudentsDialog,
  InviteStudentButton,
  NewBatchButton,
  RowBatches,
  type RosterBatch,
} from './components/students/roster-controls';
