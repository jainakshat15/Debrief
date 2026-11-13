"use client";

import { useState } from "react";
import { BookOpen, CalendarDays, ClipboardList, House, MessageSquare, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Pagination } from "@/components/ui/pagination";
import { Stepper, type StepperStep } from "@/components/ui/stepper";
import { Link } from "@/components/ui/link";
import { NavList } from "@/components/ui/nav-list";
import type { NavGroup } from "@/components/ui/nav-types";
import { Demo, DemoSection } from "../_components/demo";

const steps: StepperStep[] = [
  { id: "profile", label: "Your profile", description: "Name and subjects" },
  { id: "features", label: "Pick features", description: "Pay only for what you use" },
  { id: "batch", label: "First batch", description: "Invite students" },
  { id: "class", label: "First class", description: "Connect the bot" },
];

const navGroups: NavGroup[] = [
  {
    items: [
      { label: "Dashboard", href: "/dev/ui", icon: "house", match: "exact" },
      { label: "Classes", href: "/dev/ui/classes", icon: <CalendarDays aria-hidden className="size-[18px]" />, badge: 7 },
      { label: "Messages", href: "/dev/ui/messages", icon: <MessageSquare aria-hidden className="size-[18px]" />, badge: 3, badgeTone: "danger" },
    ],
  },
  {
    label: "Teaching",
    items: [
      { label: "Content library", href: "/dev/ui/library", icon: <BookOpen aria-hidden className="size-[18px]" />, badge: 14 },
      { label: "Assignments", href: "/dev/ui/assignments", icon: <ClipboardList aria-hidden className="size-[18px]" />, badge: "1 to grade", badgeTone: "accent" },
      { label: "Students", href: "/dev/ui/students", icon: <Users aria-hidden className="size-[18px]" /> },
    ],
  },
];

export function NavigationSection() {
  const [page, setPage] = useState(4);
  const [step, setStep] = useState(1);

  return (
    <DemoSection id="navigation" title="Navigation" description="Tabs, breadcrumbs, pagination, steppers, links and the sidebar list.">
      <Demo title="Tabs: underline" note="Arrow keys move between tabs. Scrolls sideways with fading edges on narrow screens." className="block">
        <Tabs defaultValue="summary">
          <TabsList aria-label="Class">
            <TabsTrigger value="summary" icon={<Sparkles />}>
              Summary
            </TabsTrigger>
            <TabsTrigger value="transcript">Transcript</TabsTrigger>
            <TabsTrigger value="questions" count={3}>
              Questions
            </TabsTrigger>
            <TabsTrigger value="attendance">Attendance</TabsTrigger>
            <TabsTrigger value="recording">Recording</TabsTrigger>
            <TabsTrigger value="disabled" disabled>
              Notes (off)
            </TabsTrigger>
          </TabsList>
          <TabsContent value="summary" className="text-ink-2">
            AI summary of the class, topic by topic.
          </TabsContent>
          <TabsContent value="transcript" className="text-ink-2">
            Full transcript with speakers.
          </TabsContent>
          <TabsContent value="questions" className="text-ink-2">
            3 questions waiting for your reply.
          </TabsContent>
          <TabsContent value="attendance" className="text-ink-2">
            Who joined and for how long.
          </TabsContent>
          <TabsContent value="recording" className="text-ink-2">
            The recording player.
          </TabsContent>
        </Tabs>
      </Demo>

      <Demo title="Tabs: pill, synced with the URL" note="syncWithUrl=&quot;view&quot; keeps the tab in ?view= (Suspense handled inside)." className="block">
        <Tabs variant="pill" defaultValue="week" syncWithUrl="view">
          <TabsList aria-label="Calendar view">
            <TabsTrigger value="month">Month</TabsTrigger>
            <TabsTrigger value="week">Week</TabsTrigger>
            <TabsTrigger value="agenda" count={5}>
              Agenda
            </TabsTrigger>
          </TabsList>
          <TabsContent value="month" className="text-ink-2">
            Month view
          </TabsContent>
          <TabsContent value="week" className="text-ink-2">
            Week view
          </TabsContent>
          <TabsContent value="agenda" className="text-ink-2">
            Agenda view
          </TabsContent>
        </Tabs>
      </Demo>

      <Demo title="Breadcrumbs" note="On phones only the first, parent and current item show." className="grid">
        <Breadcrumbs items={[{ label: "Classes", href: "/dev/ui" }, { label: "Graphs II" }]} />
        <Breadcrumbs
          items={[
            { label: "Content library", href: "/dev/ui" },
            { label: "Data Structures & Algorithms", href: "/dev/ui" },
            { label: "Graphs", href: "/dev/ui" },
            { label: "Shortest paths warm-up quiz" },
          ]}
        />
      </Demo>

      <Demo title="Pagination" note="Phones show “Page 4 of 20” with previous/next." className="grid">
        <Pagination page={page} pageCount={20} onPageChange={setPage} />
        <Pagination page={2} pageCount={5} getHref={(p) => `/dev/ui?page=${p}#navigation`} label="Link pagination" />
      </Demo>

      <Demo title="Stepper" className="grid gap-6">
        <Stepper steps={steps} current={step} onStepClick={setStep} />
        <div className="flex gap-2">
          <Button size="sm" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
            Back
          </Button>
          <Button size="sm" variant="primary" disabled={step === steps.length - 1} onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}>
            Next step
          </Button>
        </div>
        <Stepper steps={steps} current={2} orientation="vertical" label="Setup progress" className="max-w-xs" />
      </Demo>

      <Demo title="Link">
        <Link href="/dev/ui">Open calendar</Link>
        <Link href="/dev/ui" variant="muted">
          Muted link
        </Link>
        <p className="text-small text-ink-2">
          Inline: read the{" "}
          <Link href="/dev/ui" variant="inherit">
            billing guide
          </Link>{" "}
          before choosing.
        </p>
        <Link href="https://nextjs.org/docs">External docs</Link>
      </Demo>

      <Demo title="NavList" note="Longest matching href is current. Collapsed shows icons with tooltips; grid is used in the phone More sheet.">
        <div className="w-60 rounded-md border border-line bg-surface p-3">
          <NavList groups={navGroups} pathname="/dev/ui/classes/cls_1" iconMap={{ house: House }} label="Gallery nav" />
        </div>
        <div className="rounded-md border border-line bg-surface p-3">
          <NavList groups={navGroups} pathname="/dev/ui/messages" iconMap={{ house: House }} collapsed label="Collapsed gallery nav" />
        </div>
        <div className="w-full max-w-sm rounded-md border border-line bg-surface p-3">
          <NavList groups={navGroups} pathname="/dev/ui" iconMap={{ house: House }} layout="grid" label="Grid gallery nav" />
        </div>
      </Demo>
    </DemoSection>
  );
}
