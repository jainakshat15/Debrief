import 'server-only';
import catalogue from '../../../desktop/llms.json';
import type { Llm } from './llm-fit';

/** The models the desktop app offers, under our own names (what they are made from is on /licences). */
export const LLMS: readonly Llm[] = catalogue.models.map(
  ({ id, name, summary, tags, size, minRamGb, ramGb, cores, appleRamGb }) => ({
    id,
    name,
    summary,
    tags,
    size,
    minRamGb,
    ramGb,
    cores,
    appleRamGb,
  }),
);
