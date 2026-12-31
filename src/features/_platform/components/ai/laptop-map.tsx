'use client';

import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';
import { CLOUD_AI_OFFERED } from '@/lib/ai/cloud';
import { fmtBytes } from '@/lib/desktop/bridge';
import { LAPTOPS, llmFit, suggestedLlm, type Llm, type LlmFit } from '@/lib/desktop/llm-fit';

const TEXT: Record<LlmFit, { tone: 'success' | 'warning' | 'neutral'; text: string }> = {
  good: { tone: 'success', text: 'Runs well' },
  slow: { tone: 'warning', text: 'Slow' },
  too_big: { tone: 'neutral', text: 'Too big' },
};

/** Model against laptop: what runs where. */
export function LaptopMap({ llms }: { llms: readonly Llm[] }) {
  return (
    <details className="group rounded-md border border-line bg-surface">
      <summary className="cursor-pointer rounded-md px-4 py-3 font-semibold text-ink focus-visible:focus-ring">
        Which model for which laptop?
      </summary>
      <div className="grid gap-3 border-t border-line p-4">
        <TableContainer stickyFirstColumn tabIndex={0} role="region" aria-label="Models and laptops">
          <Table data-testid="laptop-map">
            <TableHeader>
              <TableRow>
                <TableHead>Laptop</TableHead>
                {llms.map((m) => (
                  <TableHead key={m.id}>
                    <span className="grid whitespace-nowrap">
                      {m.name.replace('Debrief ', '')}
                      <span className="text-caption font-normal text-ink-3">{fmtBytes(m.size)}</span>
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {LAPTOPS.map(({ name, example, pc }) => {
                const best = suggestedLlm(llms, pc);
                return (
                  <TableRow key={name}>
                    <TableCell>
                      <span className="grid min-w-32">
                        <span className="font-semibold text-ink">{name}</span>
                        <span className="text-caption text-ink-3">
                          {best || !CLOUD_AI_OFFERED ? example : `${example}. A cloud AI is better.`}
                        </span>
                      </span>
                    </TableCell>
                    {llms.map((m) => {
                      const fit = TEXT[llmFit(m, pc)];
                      return (
                        <TableCell key={m.id}>
                          <Badge tone={m === best ? 'accent' : fit.tone}>{m === best ? 'Best choice' : fit.text}</Badge>
                        </TableCell>
                      );
                    })}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
        <p className="text-small text-ink-3">
          Estimates from tests by others on similar computers. “Slow” still works: a class summary can take half an hour
          or more, in the background.
        </p>
      </div>
    </details>
  );
}
