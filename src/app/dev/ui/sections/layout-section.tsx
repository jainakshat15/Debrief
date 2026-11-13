"use client";

import { useState, type ReactNode } from "react";
import { Plus, CalendarDays } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Cluster } from "@/components/ui/cluster";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";
import { Grid } from "@/components/ui/grid";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/ui/section";
import { SplitView } from "@/components/ui/split-view";
import { Stack } from "@/components/ui/stack";
import { cn } from "@/components/ui/cn";
import { Demo, DemoSection } from "../_components/demo";

const THREADS = [
  { id: "a", name: "Aarav Patel", text: "At this point you said the heap can hold the same node twice…" },
  { id: "b", name: "Sneha Iyer", text: "Should I submit the DFS part today as well?" },
  { id: "c", name: "DSA Batch 7", text: "Will the Week 4 recording stay up until the mid-term?" },
];

function Box({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-sm border border-dashed border-line-strong bg-surface-2 px-3 py-2 text-small text-ink-2", className)}>
      {children}
    </div>
  );
}

export function LayoutSection() {
  const [selected, setSelected] = useState<string | null>(null);
  const thread = THREADS.find((t) => t.id === selected);

  return (
    <DemoSection id="layout" title="Layout" description="Page structure. Resize to a phone width (or use the phone preview) to see the stacking rules.">
      <Demo title="Page + PageHeader" note="eyebrow, back link, InfoTip, meta, actions (wrap under the title on phones)" className="block">
        <div className="rounded-md border border-line bg-bg p-4 max-sm:p-3">
          <Page>
            <PageHeader
              eyebrow="Saturday, November 14"
              title="Good morning, Priya"
              description="1 class later today · 13 things need you"
              actions={
                <>
                  <Button iconLeft={<CalendarDays aria-hidden />}>Open calendar</Button>
                  <Button variant="primary" iconLeft={<Plus aria-hidden />}>
                    Schedule a class
                  </Button>
                </>
              }
            />
            <PageHeader
              backHref="#layout"
              backLabel="All classes"
              title="Graphs II: Bellman-Ford & Negative Cycles"
              info="Everything about this class: recording, summary and what you shared."
              meta={
                <>
                  <Badge tone="accent">DSA Batch 7</Badge>
                  <Badge tone="info">Scheduled</Badge>
                </>
              }
              actions={<Button>Edit class</Button>}
            />
          </Page>
        </div>
      </Demo>

      <Demo title="Section" className="block">
        <Section title="Classes to review" description="Processed by AI. Answer a few quick questions before Debrief writes the summary." info="Recorded classes whose summary isn't shared yet." actions={<Button size="sm">See all</Button>}>
          <Box>Section content</Box>
        </Section>
      </Demo>

      <Demo title="Stack + Cluster" className="grid w-full grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
        {(["xs", "md", "xl"] as const).map((gap) => (
          <Stack key={gap} gap={gap}>
            <Box>Stack gap {gap}</Box>
            <Box>Item</Box>
            <Box>Item</Box>
          </Stack>
        ))}
        <Cluster>
          <Box>Cluster</Box>
          <Box>wraps</Box>
          <Box>on small</Box>
          <Box>screens</Box>
        </Cluster>
        <Cluster justify="between">
          <Box>between</Box>
          <Box>end</Box>
        </Cluster>
      </Demo>

      <Demo title="Grid" note="2 → 1 under 900px; 3/4 → 2 under 1100px → 1 on phones; main (1.55:1); auto (min item width)" className="grid w-full">
        <Grid cols={2}>
          <Box>2 cols</Box>
          <Box>2 cols</Box>
        </Grid>
        <Grid cols={4} gap="md">
          <Box>4</Box>
          <Box>4</Box>
          <Box>4</Box>
          <Box>4</Box>
        </Grid>
        <Grid cols="main">
          <Box className="h-20">main</Box>
          <Box className="h-20">aside</Box>
        </Grid>
        <Grid cols="auto" minItemWidth="180px" gap="sm">
          {Array.from({ length: 6 }, (_, i) => (
            <Box key={i}>auto {i + 1}</Box>
          ))}
        </Grid>
      </Demo>

      <Demo title="Container" note="for pages outside the shell; gutter padding" className="grid w-full">
        {(["sm", "md"] as const).map((size) => (
          <Container key={size} size={size} className="px-0">
            <Box>Container {size}</Box>
          </Container>
        ))}
      </Demo>

      <Demo title="SplitView" note="desktop: two panes; ≤ 900px: list OR detail with a back button" className="block">
        <SplitView
          className="h-80"
          hasSelection={Boolean(thread)}
          onBack={() => setSelected(null)}
          backLabel="All messages"
          listLabel="Conversations"
          detailLabel="Conversation"
          list={
            <ul className="grid">
              {THREADS.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    aria-current={selected === t.id || undefined}
                    onClick={() => setSelected(t.id)}
                    className="grid w-full gap-0.5 border-b border-line px-4 py-3 text-left hover:bg-surface-2 focus-visible:focus-ring-inset aria-[current]:bg-accent-soft"
                  >
                    <span className="font-semibold">{t.name}</span>
                    <span className="truncate text-small text-ink-2">{t.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          }
          detail={
            thread ? (
              <div className="grid gap-2 p-4">
                <h3 className="text-h3">{thread.name}</h3>
                <p className="text-ink-2">{thread.text}</p>
              </div>
            ) : null
          }
          emptyDetail={<EmptyState size="compact" title="Pick a conversation" description="Messages show here." />}
        />
      </Demo>

      <Demo title="Card in a Grid (dashboard pattern)" className="block">
        <Grid cols="main">
          <Card className="h-32">Main panel</Card>
          <Card variant="soft" className="h-32">
            Side panel
          </Card>
        </Grid>
      </Demo>
    </DemoSection>
  );
}
