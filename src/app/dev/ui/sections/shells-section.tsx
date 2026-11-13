"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Demo, DemoSection } from "../_components/demo";

const VARIANTS = [
  { value: "teacher", label: "Teacher" },
  { value: "student", label: "Student" },
  { value: "institute", label: "Institute" },
  { value: "admin", label: "Admin" },
];

export function ShellsSection() {
  const [variant, setVariant] = useState("teacher");
  const src = `/dev/ui/shell?variant=${variant}`;
  return (
    <DemoSection
      id="shells"
      title="App shells"
      description="AppShell with sample nav, workspaces, notifications and the assistant launcher. Phone: bottom tab bar + More sheet."
    >
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl aria-label="Shell variant" value={variant} onValueChange={setVariant} options={VARIANTS} />
        <Button asChild variant="ghost" size="sm" iconRight={<ExternalLink />}>
          <a href={src} target="_blank" rel="noreferrer">
            Open full page
          </a>
        </Button>
      </div>
      <div className="grid gap-5">
        <Demo title="Desktop">
          <iframe key={`d-${variant}`} title={`${variant} shell, desktop`} src={src} className="h-[600px] w-full rounded-sm border border-line bg-bg" />
        </Demo>
        <Demo title="Phone (390px)" className="justify-center">
          <iframe key={`m-${variant}`} title={`${variant} shell, phone`} src={src} className="h-[720px] w-[390px] max-w-full rounded-sm border border-line bg-bg" />
        </Demo>
      </div>
    </DemoSection>
  );
}
