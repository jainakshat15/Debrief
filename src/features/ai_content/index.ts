/**
 * Public API of ai_content (isomorphic: client components only — server logic stays behind its actions and job).
 * Callers must only render these when `ai_content` is effective for the teacher.
 */
export { manifest } from './manifest';
export { GenerateDialog, type GenerateDialogProps } from './components/generate-dialog';
export { GenerationProgress } from './components/generation-progress';
export { RefineMenu } from './components/refine-menu';
