'use client';

import { Check, LayoutGrid, RotateCcw, Shuffle, X } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, ProgressBar, SegmentedControl } from '@/components/ui';

export interface StudyCard {
  front: string;
  back: string;
}

type Mode = 'study' | 'all';

/**
 * Flashcard study mode: one card at a time, tap (or Space / Enter) to flip, then "I knew it" / "Didn't know".
 * At the end: counts, "Study the ones I missed" and "Start again". "See all cards" shows the whole deck.
 * The flip is a content swap (no 3D animation), so it works with reduced motion and screen readers.
 */
export function FlashcardStudy({ cards, title }: { cards: StudyCard[]; title: string }) {
  const [mode, setMode] = useState<Mode>('study');
  const [deck, setDeck] = useState<number[]>(() => cards.map((_, i) => i));
  const [pos, setPos] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<number[]>([]);
  const [missed, setMissed] = useState<number[]>([]);

  if (cards.length === 0) return <p className="text-small text-ink-3">This deck has no cards yet.</p>;

  const current = deck[pos];
  const card = current === undefined ? undefined : cards[current];
  const finished = pos >= deck.length;

  const restart = (indexes: number[]) => {
    setDeck(indexes);
    setPos(0);
    setFlipped(false);
    setKnown([]);
    setMissed([]);
  };
  const answer = (knewIt: boolean) => {
    if (current === undefined) return;
    if (knewIt) setKnown((k) => [...k, current]);
    else setMissed((m) => [...m, current]);
    setFlipped(false);
    setPos((p) => p + 1);
  };
  const shuffle = () => {
    const next = [...deck];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = next[i] as number;
      next[i] = next[j] as number;
      next[j] = tmp;
    }
    restart(next);
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<Mode>
          aria-label="Flashcards view"
          value={mode}
          onValueChange={setMode}
          options={[
            { value: 'study', label: 'Study' },
            { value: 'all', label: 'See all cards', icon: <LayoutGrid aria-hidden /> },
          ]}
        />
        {mode === 'study' && !finished ? (
          <Button size="sm" variant="ghost" iconLeft={<Shuffle aria-hidden />} onClick={shuffle}>
            Shuffle
          </Button>
        ) : null}
      </div>

      {mode === 'all' ? (
        <ol className="grid gap-3 sm:grid-cols-2" aria-label={`All cards in ${title}`}>
          {cards.map((c, i) => (
            <li key={i}>
              <Card variant="soft" padding="sm" className="grid gap-1">
                <span className="text-caption text-ink-3">Card {i + 1}</span>
                <span className="font-semibold text-ink">{c.front}</span>
                <span className="text-small text-ink-2">{c.back}</span>
              </Card>
            </li>
          ))}
        </ol>
      ) : finished ? (
        <div className="grid justify-items-center gap-3 py-6 text-center" role="status">
          <h3 className="text-h3 text-ink">Deck finished</h3>
          <p className="text-body text-ink-2">
            You knew <b>{known.length}</b> of {deck.length}
            {missed.length ? ` · ${missed.length} to practise again` : ' — every one!'}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {missed.length ? (
              <Button variant="primary" iconLeft={<RotateCcw aria-hidden />} onClick={() => restart(missed)}>
                Study the ones I missed
              </Button>
            ) : null}
            <Button onClick={() => restart(cards.map((_, i) => i))}>Start again</Button>
          </div>
        </div>
      ) : card ? (
        <div className="grid gap-3">
          <ProgressBar
            label={`Card ${pos + 1} of ${deck.length}`}
            value={pos}
            max={deck.length}
            showValue
            valueText={`Card ${pos + 1} of ${deck.length}`}
          />
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            aria-label={
              flipped
                ? `Answer: ${card.back}. Tap to see the question again.`
                : `Question: ${card.front}. Tap to flip.`
            }
            className="grid min-h-56 w-full place-items-center rounded-lg border border-line-strong bg-surface p-6 text-center shadow-sm transition-colors duration-(--motion-fast) hover:bg-surface-2 focus-visible:focus-ring max-sm:min-h-48"
          >
            <span className="grid gap-2">
              <span className="eyebrow">{flipped ? 'Answer' : 'Question'}</span>
              <span
                className={
                  flipped ? 'text-body text-ink whitespace-pre-wrap' : 'text-h3 text-ink whitespace-pre-wrap'
                }
              >
                {flipped ? card.back : card.front}
              </span>
              <span className="text-caption text-ink-3">
                {flipped ? 'Tap to see the question' : 'Tap a card to flip it'}
              </span>
            </span>
          </button>
          <div className="grid grid-cols-2 gap-2">
            <Button iconLeft={<X aria-hidden />} onClick={() => answer(false)} disabled={!flipped}>
              Didn&apos;t know
            </Button>
            <Button
              variant="primary"
              iconLeft={<Check aria-hidden />}
              onClick={() => answer(true)}
              disabled={!flipped}
            >
              I knew it
            </Button>
          </div>
          {!flipped ? (
            <p className="text-center text-caption text-ink-3">Flip the card, then say if you knew it.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
