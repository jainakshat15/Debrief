"use client";

import { useState } from "react";
import {
  BookOpen,
  CalendarPlus,
  Copy,
  FileText,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  Pencil,
  Settings,
  Share2,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { InfoTip } from "@/components/ui/info-tip";
import { Tooltip } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ConfirmDialog, ConfirmProvider, useConfirm } from "@/components/ui/confirm-dialog";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { CommandPalette, CommandPaletteTrigger, type CommandGroup } from "@/components/ui/command-palette";
import { toast } from "@/components/ui/toast";
import { Demo, DemoSection } from "../_components/demo";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const commandGroups: CommandGroup[] = [
  {
    id: "pages",
    label: "Pages",
    items: [
      { id: "dash", label: "Dashboard", icon: <LayoutDashboard />, href: "/dev/ui#overlays" },
      { id: "classes", label: "Classes", icon: <CalendarPlus />, description: "Scheduled and recorded classes", href: "/dev/ui#overlays" },
      { id: "students", label: "Students", icon: <Users />, keywords: ["learners", "people"], href: "/dev/ui#overlays" },
      { id: "library", label: "Content library", icon: <BookOpen />, href: "/dev/ui#overlays" },
    ],
  },
  {
    id: "actions",
    label: "Actions",
    items: [
      { id: "schedule", label: "Schedule a class", icon: <CalendarPlus />, shortcut: "S", onSelect: () => toast.info("Schedule a class") },
      { id: "quiz", label: "New quiz", icon: <FileText />, onSelect: () => toast.info("New quiz") },
      { id: "settings", label: "Feature settings", icon: <Settings />, disabled: true },
    ],
  },
];

function UseConfirmDemo() {
  const confirm = useConfirm();
  return (
    <Button
      onClick={async () => {
        const ok = await confirm({ title: "Archive DSA Batch 7?", description: "Students keep their marks. You can restore it later.", confirmLabel: "Archive batch" });
        toast(ok ? "Batch archived" : "Kept as it was");
      }}
    >
      useConfirm()
    </Button>
  );
}

export function OverlaysSection() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notify, setNotify] = useState(true);
  const [sort, setSort] = useState("newest");

  return (
    <DemoSection id="overlays" title="Overlays" description="Dialogs, sheets, menus, tips and toasts. Every overlay traps or returns focus and closes with Escape.">
      <Demo title="Dialog" note="Centered card on desktop, full-screen with sticky header and footer on phones.">
        {(["sm", "md", "lg"] as const).map((size) => (
          <Dialog key={size}>
            <DialogTrigger asChild>
              <Button variant={size === "md" ? "primary" : "secondary"}>Open {size} dialog</Button>
            </DialogTrigger>
            <DialogContent size={size}>
              <DialogHeader>
                <DialogTitle>Schedule a class</DialogTitle>
                <DialogDescription>The bot joins at the start time and records the class.</DialogDescription>
              </DialogHeader>
              <DialogBody>
                {Array.from({ length: size === "lg" ? 12 : 3 }, (_, i) => (
                  <p key={i} className="text-ink-2">
                    Paragraph {i + 1}. Long content scrolls inside the body while the header and footer stay put.
                  </p>
                ))}
              </DialogBody>
              <DialogFooter>
                <DialogClose asChild>
                  <Button>Cancel</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button variant="primary" onClick={() => toast.success("Class scheduled")}>
                    Schedule class
                  </Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        ))}
      </Demo>

      <Demo title="ConfirmDialog" note="Async confirm keeps the dialog open with a loading button; a rejection shows the error inline.">
        <ConfirmDialog
          trigger={<Button variant="danger-ghost" iconLeft={<Trash2 />}>Delete quiz</Button>}
          tone="danger"
          title="Delete “Shortest paths warm-up”?"
          description="Students lose access straight away. Marks already given stay in the gradebook."
          confirmLabel="Delete quiz"
          onConfirm={async () => {
            await wait(1200);
            toast.success("Quiz deleted");
          }}
        />
        <ConfirmDialog
          trigger={<Button>Confirm that fails</Button>}
          title="Share with DSA Batch 7?"
          confirmLabel="Share with DSA Batch 7"
          onConfirm={async () => {
            await wait(900);
            throw new Error("Couldn't share: the batch has no students yet.");
          }}
        />
        <ConfirmProvider>
          <UseConfirmDemo />
        </ConfirmProvider>
      </Demo>

      <Demo title="Sheet" note="Side sheets fill the screen on phones; the bottom sheet is for short menus.">
        {(["right", "left", "bottom"] as const).map((side) => (
          <Sheet key={side}>
            <SheetTrigger asChild>
              <Button>Open {side} sheet</Button>
            </SheetTrigger>
            <SheetContent side={side}>
              <SheetHeader>
                <SheetTitle>Class details</SheetTitle>
                <SheetDescription>Graphs II: Bellman-Ford and negative cycles</SheetDescription>
              </SheetHeader>
              <SheetBody>
                <p className="text-ink-2">Thu, Nov 19 · 6:00 PM · 60 min · DSA Batch 7</p>
                <p className="text-ink-2">4 of 6 students accepted the invite.</p>
              </SheetBody>
              <SheetFooter>
                <SheetClose asChild>
                  <Button>Close</Button>
                </SheetClose>
                <Button variant="primary">Open class</Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        ))}
      </Demo>

      <Demo title="Popover, Tooltip and InfoTip">
        <Popover>
          <PopoverTrigger asChild>
            <Button>Open popover</Button>
          </PopoverTrigger>
          <PopoverContent className="grid gap-2">
            <p className="font-semibold">Bot status</p>
            <p className="text-small text-ink-2">BrightPath Notetaker will join 2 minutes before the class starts.</p>
          </PopoverContent>
        </Popover>
        <Tooltip content="Copy join link">
          <Button iconLeft={<Copy />}>Hover me</Button>
        </Tooltip>
        <span className="inline-flex items-center gap-1 text-small font-semibold text-ink-2">
          Work to grade
          <InfoTip label="About Work to grade">Submissions waiting for a mark, oldest first.</InfoTip>
        </span>
        <span className="inline-flex items-center gap-1 text-small font-semibold text-ink-2">
          Students falling behind
          <InfoTip label="About Students falling behind" learnMoreHref="#overlays">
            Students who missed two classes in a row or scored under 40% on the last quiz.
          </InfoTip>
        </span>
      </Demo>

      <Demo title="DropdownMenu">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton label="More actions" icon={<MoreHorizontal />} variant="secondary" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Quiz</DropdownMenuLabel>
            <DropdownMenuItem icon={<Pencil />} shortcut="E">
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Copy />}>Duplicate</DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger icon={<Share2 />}>Share with</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem>DSA Batch 7</DropdownMenuItem>
                <DropdownMenuItem>JEE Physics B3</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem disabled>Export (soon)</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={notify} onCheckedChange={(v) => setNotify(v === true)}>
              Notify students
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Sort</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
              <DropdownMenuRadioItem value="newest">Newest first</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="oldest">Oldest first</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="danger" icon={<Trash2 />}>
              Delete quiz
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button>Account</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem icon={<Settings />}>Settings</DropdownMenuItem>
            <DropdownMenuItem icon={<LogOut />}>Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Demo>

      <Demo title="ContextMenu" note="Right-click or long-press. Always offer the same actions somewhere visible too.">
        <ContextMenu>
          <ContextMenuTrigger className="grid h-24 w-full max-w-sm place-items-center rounded-md border border-dashed border-line-strong text-small text-ink-3">
            Right-click or long-press here
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem icon={<Pencil />}>Rename</ContextMenuItem>
            <ContextMenuItem icon={<Copy />} shortcut="⌘D">
              Duplicate
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem tone="danger" icon={<Trash2 />}>
              Delete
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </Demo>

      <Demo title="CommandPalette" note="⌘K / Ctrl+K toggles it. Items are passed in; href items navigate.">
        <CommandPaletteTrigger onClick={() => setPaletteOpen(true)} className="w-64 max-sm:w-auto" />
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} groups={commandGroups} />
      </Demo>

      <Demo title="Toasts" note="Bottom-right on desktop; above the tab bar on phones.">
        <Button onClick={() => toast.success("Quiz saved")}>Success</Button>
        <Button onClick={() => toast.error("Couldn't save the quiz", { description: "Check your connection and try again." })}>Error</Button>
        <Button onClick={() => toast.info("The bot joins 2 minutes early")}>Info</Button>
        <Button onClick={() => toast.warning("2 students haven't accepted the invite")}>Warning</Button>
        <Button onClick={() => toast("Summary shared with DSA Batch 7", { action: { label: "Undo", onClick: () => toast("Sharing undone") } })}>
          With action
        </Button>
        <Button
          onClick={() => {
            const id = toast.loading("Uploading recording…");
            setTimeout(() => toast.success("Recording uploaded", { id }), 1500);
          }}
        >
          Loading
        </Button>
        <Button
          onClick={() =>
            void toast
              .promise(wait(1500).then(() => "Graphs II"), {
                loading: "Writing the summary…",
                success: (title) => `Summary ready for ${title}`,
                error: "Couldn't write the summary",
              })
              .catch(() => undefined)
          }
        >
          Promise
        </Button>
      </Demo>
    </DemoSection>
  );
}
