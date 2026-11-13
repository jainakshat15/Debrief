"use client";

import { useState } from "react";
import { Award, CalendarPlus, FileQuestion, MessageSquare, Sparkles, Target, Users } from "lucide-react";
import { Alert, Banner } from "@/components/ui/alert";
import { Avatar, AvatarGroup } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { CodeBlock } from "@/components/ui/code-block";
import { DescriptionList } from "@/components/ui/description-list";
import { DifficultyBadge, DifficultyMix, DifficultyPicker, type DifficultyValue } from "@/components/ui/difficulty-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { FeatureOffState } from "@/components/ui/feature-off-state";
import { Kbd } from "@/components/ui/kbd";
import { Markdown } from "@/components/ui/markdown";
import { Meter } from "@/components/ui/meter";
import { ProgressBar } from "@/components/ui/progress-bar";
import { ProgressRing } from "@/components/ui/progress-ring";
import { Separator } from "@/components/ui/separator";
import { SkeletonCard, SkeletonList, SkeletonPage, SkeletonTable, SkeletonText } from "@/components/ui/skeleton";
import { Stat, StatGrid } from "@/components/ui/stat";
import { DEFAULT_STATUS_MAP, StatusBadge } from "@/components/ui/status-badge";
import { Timeline } from "@/components/ui/timeline";
import { Demo, DemoSection } from "../_components/demo";

const TONES = ["neutral", "accent", "success", "warning", "danger", "info"] as const;

const SAMPLE_MD = `# Graphs II: summary

Dijkstra finds **shortest paths** from one source when every edge weight is *non-negative*.

- Uses a min-priority queue
- Runs in \`O((V + E) log V)\`
  1. Pop the closest vertex
  2. Relax its edges

> Bellman-Ford handles negative edges and detects negative cycles.

| Algorithm | Negative edges | Time |
| --- | --- | --- |
| Dijkstra | No | O((V+E) log V) |
| Bellman-Ford | Yes | O(VE) |

\`\`\`python
def relax(u, v, w):
    if dist[u] + w < dist[v]:
        dist[v] = dist[u] + w
\`\`\`

- [x] Watch the recording
- [ ] Try the warm-up quiz

Read more on [Wikipedia](https://en.wikipedia.org/wiki/Dijkstra%27s_algorithm). <script>alert("never rendered")</script>
`;

export function DisplaySection() {
  const [filters, setFilters] = useState<string[]>(["DSA Batch 7"]);
  const [tags, setTags] = useState(["Graphs", "Shortest paths", "Heaps"]);
  const [difficulty, setDifficulty] = useState<DifficultyValue | null>("medium");
  const [retrying, setRetrying] = useState(false);
  const [alertOpen, setAlertOpen] = useState(true);

  const toggle = (name: string) => setFilters((f) => (f.includes(name) ? f.filter((x) => x !== name) : [...f, name]));

  return (
    <DemoSection id="display" title="Display" description="Cards, badges, KPIs, progress, rich text and the empty / error / loading states.">
      <Demo title="Card" note="default, soft, elevated and interactive (whole card is a link)" className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-stretch">
        <Card>
          <CardHeader
            title="Today & upcoming"
            description="Who, what and when for the next seven days."
            info="Classes you teach or co-teach in this workspace."
            actions={<Button size="sm" variant="ghost">Full calendar</Button>}
          />
          <CardBody>
            <p className="text-small text-ink-2">Dijkstra practice clinic · 2:00 PM</p>
          </CardBody>
          <CardFooter>
            <Button size="sm">Join link</Button>
            <Button size="sm" variant="primary">Start class</Button>
          </CardFooter>
        </Card>
        <Card variant="soft">
          <CardHeader title="Soft panel" description="For grouped settings or asides." />
          <p className="text-small text-ink-2">surface-2 background, no border.</p>
        </Card>
        <Card variant="elevated">
          <CardHeader title="Elevated" description="Floating content (rare)." />
        </Card>
        <Card variant="interactive" asChild>
          <a href="#display">
            <CardHeader title="Interactive card" description="The whole card is a link. Focus it with Tab." />
          </a>
        </Card>
      </Demo>

      <Demo title="Badge" note="tones × soft / solid / outline, dot, icon, sizes">
        <div className="grid gap-2">
          {(["soft", "solid", "outline"] as const).map((variant) => (
            <div key={variant} className="flex flex-wrap gap-2">
              {TONES.map((tone) => (
                <Badge key={tone} tone={tone} variant={variant}>
                  {tone}
                </Badge>
              ))}
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="danger" dot="pulse">Live</Badge>
            <Badge tone="accent" icon={<Users aria-hidden />}>DSA Batch 7</Badge>
            <Badge size="sm">small</Badge>
            <Badge tone="info">2 new</Badge>
          </div>
        </div>
      </Demo>

      <Demo title="Chip" note="filter (toggle), removable, tones, disabled">
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            {["DSA Batch 7", "JEE Physics B3", "Advanced"].map((b) => (
              <Chip key={b} icon={<Users aria-hidden />} selected={filters.includes(b)} onClick={() => toggle(b)}>
                {b}
              </Chip>
            ))}
            <Chip onClick={() => {}} disabled>
              Disabled
            </Chip>
          </div>
          <div className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <Chip key={t} tone="accent" onRemove={() => setTags((x) => x.filter((y) => y !== t))}>
                {t}
              </Chip>
            ))}
            {tags.length === 0 && <Button size="sm" variant="link" onClick={() => setTags(["Graphs", "Shortest paths", "Heaps"])}>Reset tags</Button>}
          </div>
          <div className="flex flex-wrap gap-2">
            {TONES.map((tone) => (
              <Chip key={tone} tone={tone}>
                {tone}
              </Chip>
            ))}
          </div>
        </div>
      </Demo>

      <Demo title="StatusBadge" note="every built-in status, plus an unknown one">
        {Object.keys(DEFAULT_STATUS_MAP).map((s) => (
          <StatusBadge key={s} status={s} />
        ))}
        <StatusBadge status="needs_review" />
      </Demo>

      <Demo title="DifficultyBadge, DifficultyPicker, DifficultyMix">
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <DifficultyBadge level="easy" />
            <DifficultyBadge level="medium" />
            <DifficultyBadge level="hard" />
            <DifficultyBadge level="mixed" />
            <DifficultyBadge level="hard" compact />
          </div>
          <DifficultyPicker value={difficulty} onValueChange={setDifficulty} allowMixed />
          <DifficultyPicker value={difficulty} onValueChange={setDifficulty} size="sm" />
          <DifficultyMix easy={4} medium={3} hard={2} />
          <DifficultyMix easy={0} medium={0} hard={0} />
        </div>
      </Demo>

      <Demo title="Avatar + AvatarGroup" note="initials fallback, stable tone from the name, sizes">
        <div className="flex flex-wrap items-center gap-3">
          {(["xs", "sm", "md", "lg", "xl"] as const).map((size) => (
            <Avatar key={size} name="Priya Sharma" size={size} />
          ))}
          <Avatar name="Aarav Patel" />
          <Avatar name="Sneha Iyer" />
          <Avatar name="Kabir Singh" />
          <Avatar name="Diya Rao" />
          <Avatar name="No Photo" />
        </div>
        <AvatarGroup people={[{ name: "Aarav Patel" }, { name: "Sneha Iyer" }, { name: "Kabir Singh" }, { name: "Diya Rao" }, { name: "Rohan Gupta" }, { name: "Meera Nair" }]} max={4} />
      </Demo>

      <Demo title="Stat + StatGrid" note="KPI tiles: tone edge, InfoTip, delta, link (whole tile)" className="block">
        <StatGrid>
          <Stat label="Work to grade" value={3} hint="2 items · oldest 1 d ago" info="Submissions waiting for marks. Oldest first." tone="warning" icon={<Award aria-hidden />} href="#display" />
          <Stat label="Classes to review" value={1} hint="Recorded, not shared yet" tone="accent" icon={<Sparkles aria-hidden />} />
          <Stat label="Waiting for your reply" value={9} hint="1 question · 8 messages" tone="info" icon={<MessageSquare aria-hidden />} />
          <Stat label="Students falling behind" value={3} hint="Diya, Kabir +1" tone="danger" icon={<Target aria-hidden />} delta={{ value: "1", direction: "down", positiveIs: "down", label: "vs last week" }} />
          <Stat label="Marks so far" value={48} unit="/ 58" delta={{ value: "+6", direction: "up", label: "this week" }} />
        </StatGrid>
      </Demo>

      <Demo title="ProgressBar, ProgressRing, Meter" className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
        <ProgressBar label="Marks so far" value={48} max={58} showValue valueText="48 / 58" />
        <ProgressBar label="Uploading recording" value={null} />
        <ProgressBar label="Quiz progress" value={30} tone="info" size="lg" showValue />
        <ProgressBar label="Hidden label" value={70} hideLabel size="sm" tone="success" />
        <div className="flex items-center gap-4">
          <ProgressRing label="Course completion" value={72} />
          <ProgressRing label="Quiz score" value={4} max={10} tone="warning" size={72}>
            4/10
          </ProgressRing>
          <ProgressRing label="Attendance" value={95} tone="success" size={40} thickness={4} />
        </div>
        <Meter label="Attendance" value={92} low={60} high={85} />
        <Meter label="Average score" value={70} low={60} high={85} />
        <Meter label="Late submissions" value={8} max={10} low={3} high={6} optimum="low" valueText="8 of 10" />
      </Demo>

      <Demo title="Kbd + Separator">
        <span className="text-small text-ink-2">
          Search <Kbd>Ctrl</Kbd> <Kbd>K</Kbd>
        </span>
        <div className="grid w-full gap-3">
          <Separator />
          <Separator label="or" />
          <div className="flex h-6 items-center gap-3 text-small">
            Left <Separator orientation="vertical" /> Right
          </div>
        </div>
      </Demo>

      <Demo title="DescriptionList" note="1 column (term beside value) and 2 columns; stacks on phones" className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
        <DescriptionList
          items={[
            { term: "Batch", description: "DSA Batch 7" },
            { term: "Starts", description: "Thu, Nov 19 · 6:00 PM" },
            { term: "Recording", description: "BrightPath Notetaker joins 2 min early", info: "The bot records audio and video for the summary." },
          ]}
        />
        <DescriptionList
          columns={2}
          items={[
            { term: "Students", description: "24" },
            { term: "Classes", description: "18" },
            { term: "Average score", description: "71%" },
            { term: "Attendance", description: "92%" },
          ]}
        />
      </Demo>

      <Demo title="Timeline">
        <Timeline
          className="w-full max-w-md"
          items={[
            { id: "1", title: "Class scheduled", time: "Nov 12, 10:02 AM", tone: "info", icon: <CalendarPlus aria-hidden /> },
            { id: "2", title: "Recording ready", time: "Nov 14, 3:55 PM", description: "Transcript: 45 min, 3 speakers", tone: "accent", status: <StatusBadge status="ready" size="sm" /> },
            { id: "3", title: "Summary failed", time: "Nov 14, 4:01 PM", tone: "danger", status: <StatusBadge status="failed" size="sm" /> },
            { id: "4", title: "Quiz shared with DSA Batch 7", time: "Nov 14, 5:10 PM" },
          ]}
        />
      </Demo>

      <Demo title="Markdown" note="safe renderer for AI output (no raw HTML; the <script> in the source is dropped)" className="block">
        <Markdown>{SAMPLE_MD}</Markdown>
      </Demo>

      <Demo title="CodeBlock" className="block">
        <CodeBlock language="typescript" code={`export function relax(dist: number[], u: number, v: number, w: number): boolean {\n  if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; return true; } // a deliberately long line to show horizontal scrolling and the wrap toggle\n  return false;\n}`} />
      </Demo>

      <Demo title="Alert + Banner" className="grid w-full">
        {alertOpen && (
          <Alert tone="info" title="Recording bot is joining" onDismiss={() => setAlertOpen(false)} action={<Button size="sm">View class</Button>}>
            BrightPath Notetaker will ask to join your Zoom call in about a minute.
          </Alert>
        )}
        {!alertOpen && <Button size="sm" variant="link" onClick={() => setAlertOpen(true)}>Show dismissed alert</Button>}
        <Alert tone="success" title="Quiz shared with DSA Batch 7" />
        <Alert tone="warning" title="2 students haven&apos;t joined yet">They won&apos;t see shared content until they accept the invite.</Alert>
        <Alert tone="danger" title="We couldn't process the recording">The file looks damaged. Upload it again or contact support.</Alert>
        <Banner tone="warning" title="Your trial ends in 3 days" action={<Button size="sm" variant="primary">Choose features</Button>} />
      </Demo>

      <Demo title="Callout" className="grid w-full">
        <Callout tone="tip" title="Tip">Share the summary before the next class so students can revise.</Callout>
        <Callout tone="ai" title="Written by AI">Check it before sharing. You can edit any part.</Callout>
        <Callout tone="note">Students only see what you share.</Callout>
        <Callout tone="warning" title="Heads up">Changing the batch moves all its classes.</Callout>
        <Callout tone="neutral">Neutral aside.</Callout>
      </Demo>

      <Demo title="EmptyState" className="grid w-full grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
        <Card>
          <EmptyState
            icon={<CalendarPlus />}
            title="No classes yet"
            description="Schedule your first class and Debrief will record it and write the summary."
            action={<Button variant="primary">Schedule class</Button>}
            secondaryAction={<Button variant="ghost">Upload a recording</Button>}
          />
        </Card>
        <Card>
          <EmptyState size="compact" icon={<FileQuestion />} title="No quizzes match" description="Try a different filter." />
        </Card>
      </Demo>

      <Demo title="ErrorState + FeatureOffState" className="grid w-full grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
        <Card>
          <ErrorState
            onRetry={() => {
              setRetrying(true);
              setTimeout(() => setRetrying(false), 1200);
            }}
            retrying={retrying}
            code="req_8f2a91"
          />
        </Card>
        <Card>
          <FeatureOffState feature="Quizzes" action={<Button variant="primary">Open feature settings</Button>} />
        </Card>
        <Card>
          <FeatureOffState />
        </Card>
      </Demo>

      <Demo title="Skeleton presets" note="text, list, card, table and whole page (for loading.tsx)" className="grid w-full grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
        <SkeletonText lines={4} />
        <SkeletonList rows={3} />
        <SkeletonCard />
        <SkeletonTable rows={3} cols={3} />
        <div className="col-span-full">
          <SkeletonPage />
        </div>
      </Demo>
    </DemoSection>
  );
}
