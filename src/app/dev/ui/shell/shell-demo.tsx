"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarPlus, Calendar as CalendarIcon } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { AssistantLauncher } from "@/components/shell/assistant-launcher";
import { NotificationBell } from "@/components/shell/notification-bell";
import type { AccountItem, NavGroup, ShellVariant, Workspace } from "@/components/shell/types";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Page } from "@/components/ui/page";
import { PageHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { toast } from "@/components/ui/toast";

const NAV: Record<ShellVariant, NavGroup[]> = {
  teacher: [
    {
      items: [
        { label: "Dashboard", href: "/dev/ui/shell", icon: "dashboard", match: "exact" },
        { label: "Classes", href: "/dev/ui/shell/classes", icon: "classes", badge: 7 },
        { label: "Calendar", href: "/dev/ui/shell/calendar", icon: "calendar" },
        { label: "Messages", href: "/dev/ui/shell/messages", icon: "messages", badge: 11, badgeTone: "accent" },
        { label: "Plan classes", href: "/dev/ui/shell/plan", icon: "planner" },
        { label: "Content library", href: "/dev/ui/shell/library", icon: "library", badge: 14 },
        { label: "Assignments", href: "/dev/ui/shell/assignments", icon: "assignments", badge: "1 to grade" },
        { label: "Students", href: "/dev/ui/shell/students", icon: "students", badge: 10 },
      ],
    },
    { label: "Settings", items: [{ label: "Features & billing", href: "/dev/ui/shell/features", icon: "features" }] },
  ],
  student: [
    {
      items: [
        { label: "Home", href: "/dev/ui/shell", icon: "home", match: "exact" },
        { label: "Assignments", href: "/dev/ui/shell/assignments", icon: "assignments" },
        { label: "Marks", href: "/dev/ui/shell/marks", icon: "marks" },
        { label: "Messages", href: "/dev/ui/shell/messages", icon: "messages", badge: 3 },
        { label: "Classes", href: "/dev/ui/shell/classes", icon: "classes" },
        { label: "Library", href: "/dev/ui/shell/library", icon: "library" },
      ],
    },
  ],
  admin: [
    {
      items: [
        { label: "Overview", href: "/dev/ui/shell", icon: "dashboard", match: "exact" },
        { label: "Features", href: "/dev/ui/shell/features", icon: "features" },
        { label: "Pricing", href: "/dev/ui/shell/pricing", icon: "billing" },
        { label: "AI tiers", href: "/dev/ui/shell/ai", icon: "assistant" },
        { label: "Usage", href: "/dev/ui/shell/usage", icon: "usage" },
        { label: "Institutes", href: "/dev/ui/shell/institutes", icon: "institutes" },
        { label: "Teachers", href: "/dev/ui/shell/teachers", icon: "teachers" },
      ],
    },
  ],
  institute: [
    {
      items: [
        { label: "Overview", href: "/dev/ui/shell", icon: "dashboard", match: "exact" },
        { label: "Teachers", href: "/dev/ui/shell/teachers", icon: "teachers" },
        { label: "Batches", href: "/dev/ui/shell/batches", icon: "batches" },
        { label: "Students", href: "/dev/ui/shell/students", icon: "students" },
        { label: "Features", href: "/dev/ui/shell/features", icon: "features" },
        { label: "Settings", href: "/dev/ui/shell/settings", icon: "settings" },
      ],
    },
  ],
};

const WORKSPACES: Workspace[] = [
  { id: "ws_personal", name: "Priya Sharma", type: "personal", role: "owner" },
  { id: "ws_bright", name: "BrightPath Academy", type: "institute", role: "teacher", subtitle: "Data structures", brand: "teal" },
  { id: "ws_north", name: "Northfield Institute", type: "institute", role: "admin", brand: "indigo" },
];

const ACCOUNT: AccountItem[] = [
  { label: "Profile", href: "/dev/ui/shell/profile", icon: "profile" },
  { label: "Settings", href: "/dev/ui/shell/settings", icon: "settings" },
];

function isVariant(v: string | null): v is ShellVariant {
  return v === "teacher" || v === "student" || v === "admin" || v === "institute";
}

export function ShellDemo() {
  const params = useSearchParams();
  const raw = params.get("variant");
  const variant: ShellVariant = isVariant(raw) ? raw : "teacher";
  const [active, setActive] = useState("ws_bright");
  const workspace = WORKSPACES.find((w) => w.id === active);
  const usesWorkspaces = variant === "teacher" || variant === "institute";

  return (
    <AppShell
      variant={variant}
      nav={NAV[variant]}
      user={{ name: variant === "student" ? "Aarav Patel" : "Priya Sharma", email: "priya@example.com" }}
      workspace={usesWorkspaces ? workspace : undefined}
      workspaces={usesWorkspaces ? WORKSPACES : undefined}
      onWorkspaceSwitch={async (id) => {
        await new Promise((r) => setTimeout(r, 400));
        setActive(id);
        toast.success(`Switched to ${WORKSPACES.find((w) => w.id === id)?.name ?? "workspace"}`);
      }}
      workspaceLinks={[{ label: "Join an institute", href: "/dev/ui/shell/join", icon: "institutes" }]}
      accountItems={ACCOUNT}
      onSignOut={async () => {
        await new Promise((r) => setTimeout(r, 400));
        toast.info("Signed out (demo)");
      }}
      sidebarFooter={
        variant === "teacher" ? (
          <div className="grid gap-1">
            <p className="eyebrow">Class recorder</p>
            <p className="text-small text-ink-2">BrightPath Notetaker</p>
          </div>
        ) : undefined
      }
      notifications={
        <NotificationBell count={12}>
          <ul className="divide-y divide-line">
            {["Aarav submitted Graphs worksheet", "Summary ready: Dijkstra practice clinic", "Sneha asked a question in DSA Batch 7"].map((t) => (
              <li key={t} className="p-3 text-small">
                {t}
              </li>
            ))}
          </ul>
        </NotificationBell>
      }
      assistant={
        <AssistantLauncher subtitle="Knows your classes and batches">
          <div className="grid gap-3 p-4 text-small">
            <p className="rounded-md border border-line bg-surface p-3">Hi Priya. Ask me to schedule a class, draft a quiz or find a student.</p>
          </div>
        </AssistantLauncher>
      }
    >
      <Page>
        <PageHeader
          eyebrow="Saturday, November 14"
          title={variant === "student" ? "Hi Aarav" : "Good morning, Priya"}
          description="1 class later today · 13 things need you"
          actions={
            <>
              <Button iconLeft={<CalendarIcon />}>Open calendar</Button>
              <Button variant="primary" iconLeft={<CalendarPlus />}>
                Schedule a class
              </Button>
            </>
          }
        />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5 max-sm:grid-cols-2">
          <Stat label="Work to grade" value={3} hint="2 items · oldest 1 d ago" info="Submissions waiting for your marks." />
          <Stat label="Classes to review" value={1} hint="Recorded, not shared yet" />
          <Stat label="Waiting for your reply" value={9} hint="1 question · 8 messages" />
          <Stat label="Students falling behind" value={3} hint="Diya, Kabir +1" />
        </div>
        <Card>
          <CardHeader title="Today & upcoming" description="Who, what and when for the next seven days." />
          <CardBody>
            <p className="text-ink-2">Scroll to check the sticky top bar and the phone tab bar.</p>
            <div className="h-[900px]" />
          </CardBody>
        </Card>
      </Page>
    </AppShell>
  );
}
