/** Which AI model suits which computer. The same rule makes the advice in the app and the table on the website. */
export interface Llm {
  id: string;
  name: string;
  summary: string;
  tags: string[];
  size: number;
  /** Below this it doesn't fit in memory. */
  minRamGb: number;
  /** Comfortable from here on; null: only on computers with an Apple chip. */
  ramGb: number | null;
  cores: number | null;
  appleRamGb: number;
}
export interface Laptop {
  ramGb: number;
  realCores: number;
  appleChip: boolean;
}
export type LlmFit = 'good' | 'slow' | 'too_big';

/** Computers report a bit less memory than is printed on the box. */
const about = (gb: number) => gb * 0.9;

export function llmFit(m: Llm, pc: Laptop): LlmFit {
  if (pc.ramGb < about(m.minRamGb)) return 'too_big';
  const good = pc.appleChip
    ? pc.ramGb >= about(m.appleRamGb)
    : m.ramGb !== null && m.cores !== null && pc.ramGb >= about(m.ramGb) && pc.realCores >= m.cores;
  return good ? 'good' : 'slow';
}

/** The best one that runs well (they are listed best first); null: a cloud AI is the better choice. */
export const suggestedLlm = (models: readonly Llm[], pc: Laptop): Llm | null =>
  models.find((m) => llmFit(m, pc) === 'good') ?? null;

export const LAPTOPS: readonly { name: string; example: string; pc: Laptop }[] = [
  { name: '4 GB memory', example: 'Older or basic laptop', pc: { ramGb: 4, realCores: 2, appleChip: false } },
  { name: '8 GB memory, 2 cores', example: 'Core i3, 6 years or older', pc: { ramGb: 8, realCores: 2, appleChip: false } },
  { name: '8 GB memory, 4 cores', example: 'Core i5 or Ryzen 5 laptop', pc: { ramGb: 8, realCores: 4, appleChip: false } },
  { name: '16 GB memory, 4 cores', example: 'Core i5 or i7, some years old', pc: { ramGb: 16, realCores: 4, appleChip: false } },
  { name: '16 GB memory, 6 cores or more', example: 'Newer Core i5, i7, Ryzen 5, 7', pc: { ramGb: 16, realCores: 8, appleChip: false } },
  { name: '32 GB memory, 6 cores or more', example: 'Powerful work laptop', pc: { ramGb: 32, realCores: 10, appleChip: false } },
  { name: 'Mac, M1 or newer, 8 GB', example: 'MacBook Air', pc: { ramGb: 8, realCores: 8, appleChip: true } },
  { name: 'Mac, M1 or newer, 16 GB', example: 'MacBook Air or Pro', pc: { ramGb: 16, realCores: 8, appleChip: true } },
  { name: 'Mac, M1 or newer, 32 GB', example: 'MacBook Pro', pc: { ramGb: 32, realCores: 10, appleChip: true } },
];
