import {
  addStudentCommentAction,
  addTeacherCommentAction,
  deleteStudentCommentAction,
  deleteTeacherCommentAction,
} from './actions';

/** The comment thread UI runs in /teach and /learn: these pick the teacher or student action for the side in use. */
export type CommentSide = 'teacher' | 'student';

export function addComment(as: CommentSide, input: { classId: string; segmentId: string; body: string }) {
  return as === 'teacher' ? addTeacherCommentAction(input) : addStudentCommentAction(input);
}

export function deleteCommentAs(as: CommentSide, commentId: string) {
  return as === 'teacher' ? deleteTeacherCommentAction({ commentId }) : deleteStudentCommentAction({ commentId });
}
