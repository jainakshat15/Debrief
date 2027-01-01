import type { Metadata } from 'next';
import { Container, Link } from '@/components/ui';

export const metadata: Metadata = { title: 'Credits and licences' };

/** Required by the licences of the models (attribution). The same list ships with the app: desktop/THIRD-PARTY.md. */
const MODELS = [
  { ours: 'Debrief Swift', model: 'TinyASR (Hindi and English)', by: 'Telegram', licence: 'Apache 2.0', url: 'https://huggingface.co/TelegramMessenger/TinyASR' },
  { ours: 'Debrief Swift', model: 'Silero VAD', by: 'Silero', licence: 'MIT', url: 'https://github.com/snakers4/silero-vad' },
  { ours: 'Debrief Core', model: 'Nemotron 3.5 ASR Streaming 0.6B', by: 'NVIDIA', licence: 'OpenMDW 1.1', url: 'https://huggingface.co/nvidia/nemotron-3.5-asr-streaming-0.6b' },
  { ours: 'Debrief English Pro', model: 'Parakeet TDT 0.6B v3', by: 'NVIDIA', licence: 'CC BY 4.0', url: 'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3' },
];
const AI_MODELS = [
  { ours: 'Debrief AI Max', model: 'Gemma 4 26B A4B', by: 'Google', licence: 'Apache 2.0', url: 'https://huggingface.co/google/gemma-4-26B-A4B-it' },
  { ours: 'Debrief AI Balanced', model: 'Gemma 4 E4B', by: 'Google', licence: 'Apache 2.0', url: 'https://huggingface.co/google/gemma-4-E4B-it' },
  { ours: 'Debrief AI Quick', model: 'Gemma 4 E2B', by: 'Google', licence: 'Apache 2.0', url: 'https://huggingface.co/google/gemma-4-E2B-it' },
  { ours: 'Debrief AI Deep', model: 'Qwen3.5 9B', by: 'Alibaba Cloud', licence: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3.5-9B' },
  { ours: 'Debrief AI Languages', model: 'Qwen3.5 4B', by: 'Alibaba Cloud', licence: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3.5-4B' },
  { ours: 'Debrief AI Mini', model: 'Qwen3.5 2B', by: 'Alibaba Cloud', licence: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3.5-2B' },
];
const SOFTWARE = [
  { name: 'llama.cpp', licence: 'MIT', url: 'https://github.com/ggml-org/llama.cpp' },
  { name: 'TinyASR', licence: 'Apache 2.0', url: 'https://github.com/dkaraush/tinyasr' },
  { name: 'sherpa-onnx', licence: 'Apache 2.0', url: 'https://github.com/k2-fsa/sherpa-onnx' },
  { name: 'ONNX Runtime', licence: 'MIT', url: 'https://github.com/microsoft/onnxruntime' },
  { name: 'Tauri', licence: 'MIT or Apache 2.0', url: 'https://tauri.app' },
  { name: 'Symphonia', licence: 'MPL 2.0', url: 'https://github.com/pdeljanov/Symphonia' },
  { name: 'Opus', licence: 'BSD', url: 'https://opus-codec.org' },
];

export default function LicencesPage() {
  return (
    <Container className="py-14 max-sm:py-8">
      <article className="mx-auto grid max-w-[70ch] gap-8">
        <header className="grid gap-2">
          <h1 className="text-h1">Credits and licences</h1>
          <p className="text-ink-2">The desktop app is built with the work of others. Thank you.</p>
        </header>
        <section className="grid gap-3">
          <h2 className="text-h2">Speech models</h2>
          <p className="text-ink-2">
            We offer these models under our own names, in the smaller format prepared by the sherpa-onnx project.
          </p>
          <ul className="grid list-disc gap-1.5 pl-5 text-ink-2">
            {MODELS.map((m) => (
              <li key={m.model}>
                <strong className="text-ink">{m.ours}</strong> is <Link href={m.url}>{m.model}</Link> by {m.by} ({m.licence})
              </li>
            ))}
          </ul>
        </section>
        <section className="grid gap-3">
          <h2 className="text-h2">AI models</h2>
          <p className="text-ink-2">
            Also under our own names, unchanged, in the smaller format (GGUF, 4-bit) prepared by ggml-org and Unsloth.
          </p>
          <ul className="grid list-disc gap-1.5 pl-5 text-ink-2">
            {AI_MODELS.map((m) => (
              <li key={m.model}>
                <strong className="text-ink">{m.ours}</strong> is <Link href={m.url}>{m.model}</Link> by {m.by} ({m.licence})
              </li>
            ))}
          </ul>
        </section>
        <section className="grid gap-3">
          <h2 className="text-h2">Software</h2>
          <ul className="grid list-disc gap-1.5 pl-5 text-ink-2">
            {SOFTWARE.map((s) => (
              <li key={s.name}>
                <Link href={s.url}>{s.name}</Link> ({s.licence})
              </li>
            ))}
          </ul>
        </section>
      </article>
    </Container>
  );
}
