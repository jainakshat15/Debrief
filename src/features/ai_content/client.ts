/**
 * Client entry for other features' forms. Render these only when `ai_content` is effective for the teacher (the
 * action behind them is gated by `ai_content` too).
 */
export { DraftAssignmentButton, type DraftAssignmentButtonProps } from './components/draft-assignment-button';
export { ASSIGNMENT_DRAFT_KINDS, type AssignmentDraft, type AssignmentDraftKind } from './schemas';
