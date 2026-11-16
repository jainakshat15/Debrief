import { getTeacherContext } from '@/lib/context';
import { AiContextSettings } from './components/settings/ai-context-settings';
import { loadAiContext } from './server/ai-context';

/** Settings → AI context: the context layers the AI reads, teaching style, emphasis, tone and language. */
export default async function AiContextSettingsSection() {
  const ctx = await getTeacherContext();
  return <AiContextSettings initial={await loadAiContext(ctx)} />;
}
