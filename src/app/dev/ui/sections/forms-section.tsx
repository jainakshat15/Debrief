"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { ArrowRight, Bold, CalendarPlus, Italic, LayoutGrid, List, Pencil, Plus, Trash2, Underline } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Checkbox, CheckboxCard } from "@/components/ui/checkbox";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { CopyButton } from "@/components/ui/copy-button";
import { WhatsAppButton } from "@/components/ui/whatsapp-button";
import { DatePicker } from "@/components/ui/date-picker";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Field, Fieldset } from "@/components/ui/field";
import { FileDropzone, type DropzoneFile } from "@/components/ui/file-dropzone";
import { applyServerErrors, Form, FormActions, FormError, FormField, FormSubmit, useZodForm } from "@/components/ui/form";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { RadioGroup } from "@/components/ui/radio-group";
import { SearchInput } from "@/components/ui/search-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { TagInput } from "@/components/ui/tag-input";
import { Textarea } from "@/components/ui/textarea";
import { TimePicker } from "@/components/ui/time-picker";
import { Demo, DemoSection } from "../_components/demo";

const batches: ComboboxOption[] = [
  { value: "dsa7", label: "DSA Batch 7", group: "BrightPath Academy" },
  { value: "dsa8", label: "DSA Batch 8", group: "BrightPath Academy" },
  { value: "jee3", label: "JEE Physics B3", group: "Personal", description: "Mon · Wed · Fri" },
  { value: "adv", label: "Advanced Algorithms", group: "Personal", description: "Weekend batch" },
  { value: "old", label: "Archived batch", group: "Personal", disabled: true },
];

const subjects = [
  { value: "dsa", label: "Data Structures & Algorithms" },
  { value: "physics", label: "Physics" },
  { value: "maths", label: "Mathematics" },
  { value: "chem", label: "Chemistry", disabled: true },
];

const classSchema = z.object({
  title: z.string().trim().min(3, "Give the class a title (3 or more characters)."),
  batch: z.string({ error: "Choose a batch." }).min(1, "Choose a batch."),
  duration: z.number({ error: "Enter a duration." }).int().min(15, "At least 15 minutes.").max(240, "At most 4 hours."),
  link: z.url("Paste the full meeting link, starting with https://"),
  notes: z.string().max(500, "Keep notes under 500 characters.").optional(),
  record: z.boolean(),
});

function ExampleForm() {
  const form = useZodForm(classSchema, {
    defaultValues: { title: "", batch: "", duration: 60, link: "", notes: "", record: true },
  });
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <Form
      form={form}
      className="w-full max-w-2xl"
      onSubmit={async (values) => {
        setSaved(null);
        await new Promise((r) => setTimeout(r, 700));
        if (values.title.toLowerCase().includes("graphs")) {
          applyServerErrors(form, { title: ["A class with this title is already scheduled for this batch."] }, "Couldn't schedule the class. Fix the highlighted field.");
          return;
        }
        setSaved(`Scheduled "${values.title}".`);
      }}
    >
      <FormError />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField control={form.control} name="title" label="Class title" required hint='Try "Graphs" to see a server error.' className="sm:col-span-2">
          {(field) => <Input placeholder="e.g. Shortest paths recap" {...field} />}
        </FormField>
        <FormField control={form.control} name="batch" label="Batch" required info="Students in this batch get the invite and the summary.">
          {(field) => (
            <Combobox
              options={batches}
              value={field.value || null}
              onValueChange={(v) => {
                field.onChange(v ?? "");
                field.onBlur();
              }}
            />
          )}
        </FormField>
        <FormField control={form.control} name="duration" label="Duration">
          {(field) => (
            <NumberInput
              name={field.name}
              ref={field.ref}
              value={field.value}
              onValueChange={(v) => field.onChange(v ?? Number.NaN)}
              onBlur={field.onBlur}
              min={15}
              max={240}
              step={15}
              unit="min"
            />
          )}
        </FormField>
        <FormField control={form.control} name="link" label="Meeting link" required className="sm:col-span-2">
          {(field) => <Input type="url" inputMode="url" placeholder="https://meet.google.com/…" {...field} />}
        </FormField>
        <FormField control={form.control} name="notes" label="Notes for students" optional className="sm:col-span-2">
          {(field) => <Textarea showCount maxLength={500} {...field} value={field.value ?? ""} />}
        </FormField>
        <FormField control={form.control} name="record" label="Recording" hideLabel className="sm:col-span-2">
          {(field) => (
            <Switch
              label="Record this class"
              description="The Debrief bot joins, records and writes the summary."
              checked={field.value}
              onCheckedChange={field.onChange}
            />
          )}
        </FormField>
      </div>
      {saved && (
        <p role="status" className="text-small font-semibold text-success">
          {saved}
        </p>
      )}
      <FormActions sticky>
        <Button variant="ghost" onClick={() => form.reset()}>
          Reset
        </Button>
        <FormSubmit iconLeft={<CalendarPlus />}>Schedule class</FormSubmit>
      </FormActions>
    </Form>
  );
}

function UploadDemo() {
  const [files, setFiles] = useState<DropzoneFile[]>([
    { id: "a", name: "week-4-recording.mp4", size: 734_003_200, status: "uploading", progress: 42 },
    { id: "b", name: "graphs-notes.pdf", size: 1_240_000, status: "done", progress: 100 },
    { id: "c", name: "slides.key", size: 9_800_000, status: "error", error: "Upload failed. Try again." },
  ]);
  useEffect(() => {
    const t = setInterval(() => {
      setFiles((prev) =>
        prev.map((f) => (f.status === "uploading" ? { ...f, progress: (f.progress ?? 0) >= 100 ? 0 : (f.progress ?? 0) + 7 } : f)),
      );
    }, 600);
    return () => clearInterval(t);
  }, []);
  return (
    <Field label="Class materials" hint="PDFs, slides or a recording." className="w-full max-w-xl">
      <FileDropzone files={files} onFilesChange={setFiles} accept=".pdf,.pptx,.key,video/*" maxSize={2 * 1024 * 1024 * 1024} maxFiles={5} title="Drop files here or browse" />
    </Field>
  );
}

export function FormsSection() {
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<"list" | "grid">("list");
  const [search, setSearch] = useState("");
  const [batch, setBatch] = useState<string | null>("dsa7");
  const [multi, setMulti] = useState<string[]>(["dsa7", "jee3"]);
  const [date, setDate] = useState<Date | null>(null);
  const [when, setWhen] = useState<Date | null>(null);
  const [checked, setChecked] = useState<boolean | "indeterminate">("indeterminate");
  const [pass, setPass] = useState([40]);
  const [tags, setTags] = useState<string[]>(["graphs", "dijkstra"]);

  return (
    <DemoSection id="forms" title="Actions & forms" description="Buttons, inputs and the zod-wired Form. Every control takes its label, hint and error from Field.">
      <Demo title="Button — variants">
        <Button variant="primary">Schedule class</Button>
        <Button>Open calendar</Button>
        <Button variant="outline">Share with batch</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="danger">Delete class</Button>
        <Button variant="danger-ghost">Remove</Button>
        <Button variant="link">View all</Button>
      </Demo>
      <Demo title="Button — sizes, icons, states">
        <Button size="sm" iconLeft={<Plus />}>
          Add topic
        </Button>
        <Button size="md" variant="primary" iconLeft={<CalendarPlus />}>
          Schedule class
        </Button>
        <Button size="lg" variant="primary" iconRight={<ArrowRight />}>
          Continue
        </Button>
        <Button
          variant="primary"
          loading={loading}
          loadingText="Saving…"
          onClick={() => {
            setLoading(true);
            setTimeout(() => setLoading(false), 1500);
          }}
        >
          Save quiz
        </Button>
        <Button disabled>Disabled</Button>
        <Button asChild variant="secondary" iconRight={<ArrowRight />}>
          <Link href="#forms">As a link</Link>
        </Button>
        <Button fullWidth variant="secondary" className="sm:hidden">
          Full width on phones
        </Button>
      </Demo>
      <Demo title="IconButton" note="label is required (accessible name + tooltip).">
        <IconButton label="Edit class" icon={<Pencil />} />
        <IconButton label="Add" icon={<Plus />} variant="secondary" />
        <IconButton label="Add" icon={<Plus />} variant="primary" />
        <IconButton label="Delete" icon={<Trash2 />} variant="danger" />
        <IconButton label="Saving" icon={<Pencil />} loading />
        <IconButton label="Small" icon={<Pencil />} size="sm" />
        <IconButton label="Large" icon={<Pencil />} size="lg" variant="secondary" />
      </Demo>
      <Demo title="ButtonGroup and CopyButton">
        <ButtonGroup aria-label="Formatting">
          <Button aria-label="Bold" iconLeft={<Bold />} />
          <Button aria-label="Italic" iconLeft={<Italic />} />
          <Button aria-label="Underline" iconLeft={<Underline />} />
        </ButtonGroup>
        <ButtonGroup aria-label="Pages">
          <Button>Previous</Button>
          <Button>Next</Button>
        </ButtonGroup>
        <ButtonGroup aria-label="Actions" variant="spaced">
          <Button>Preview</Button>
          <Button variant="primary">Publish</Button>
        </ButtonGroup>
        <CopyButton value="https://debrief.app/join/dsa7-x2k9" label="Copy invite link" />
        <CopyButton value="DSA7-X2K9" label="Copy join code" iconOnly />
        <WhatsAppButton title="Graphs quiz" note="Closes Friday." path="/learn/quizzes" />
      </Demo>

      <Demo title="Example form" note="zod schema + react-hook-form; inline errors, server errors, loading submit.">
        <ExampleForm />
      </Demo>

      <Demo title="Input, Textarea, Field states" className="grid w-full gap-4 sm:grid-cols-2">
        <Field label="Class title" hint="Students see this in their timeline.">
          <Input placeholder="e.g. Graphs II" />
        </Field>
        <Field label="Fee" required info="Monthly fee in rupees, before taxes.">
          <Input inputMode="numeric" leading={<span className="text-small">₹</span>} defaultValue="1500" />
        </Field>
        <Field label="Meeting link" error="Paste the full link, starting with https://">
          <Input defaultValue="meet.google.com/abc" />
        </Field>
        <Field label="Workspace" disabled hint="You can't change this.">
          <Input defaultValue="BrightPath Academy" />
        </Field>
        <Field label="Feedback" optional className="sm:col-span-2">
          <Textarea placeholder="What went well in this class?" showCount maxLength={300} />
        </Field>
      </Demo>

      <Demo title="Select and Combobox" className="grid w-full gap-4 sm:grid-cols-2">
        <Field label="Subject">
          <Select options={subjects} placeholder="Choose a subject" />
        </Field>
        <Field label="Subject (error)" error="Choose a subject.">
          <Select options={subjects} />
        </Field>
        <Field label="Batch" info="Search by batch name.">
          <Combobox options={batches} value={batch} onValueChange={setBatch} />
        </Field>
        <Field label="Share with batches">
          <Combobox multiple options={batches} value={multi} onValueChange={setMulti} />
        </Field>
      </Demo>

      <Demo title="Checkbox, RadioGroup, Switch" className="grid w-full gap-5 sm:grid-cols-2">
        <Fieldset legend="Notify students">
          <Checkbox label="Select all" checked={checked} onCheckedChange={setChecked} />
          <Checkbox label="Email" defaultChecked description="Sent when the summary is ready." />
          <Checkbox label="In-app" />
          <Checkbox label="SMS (not available)" disabled />
        </Fieldset>
        <Fieldset legend="Difficulty" hint="Used to balance quizzes.">
          <RadioGroup
            defaultValue="medium"
            options={[
              { value: "easy", label: "Easy" },
              { value: "medium", label: "Medium" },
              { value: "hard", label: "Hard", description: "Fewer students finish." },
            ]}
          />
        </Fieldset>
        <Fieldset legend="Features" className="sm:col-span-2">
          <div className="grid gap-2 sm:grid-cols-2">
            <CheckboxCard label="Quizzes" description="₹199 / month" defaultChecked />
            <CheckboxCard label="Class Q&A" description="₹99 / month" />
          </div>
        </Fieldset>
        <Fieldset legend="Plan" className="sm:col-span-2">
          <RadioGroup
            variant="card"
            orientation="horizontal"
            defaultValue="standard"
            aria-label="Plan"
            options={[
              { value: "economy", label: "Economy", description: "Fast, lower cost" },
              { value: "standard", label: "Standard", description: "Recommended" },
              { value: "premium", label: "Premium", description: "Best quality" },
            ]}
          />
        </Fieldset>
        <div className="grid gap-3 sm:col-span-2">
          <Switch label="Auto-share summaries" description="Students get them as soon as you approve." defaultChecked />
          <Switch label="Weekly digest" labelPosition="start" className="max-w-sm" />
          <Switch label="Disabled" disabled />
          <Switch aria-label="Compact switch" size="sm" defaultChecked />
        </div>
      </Demo>

      <Demo title="Slider, NumberInput, SegmentedControl" className="grid w-full gap-5 sm:grid-cols-2">
        <Field label="Pass mark" hint="Students below this are flagged.">
          <Slider value={pass} onValueChange={setPass} min={0} max={100} step={5} showValue formatValue={(v) => `${v}%`} />
        </Field>
        <Field label="Questions">
          <NumberInput defaultValue={10} min={1} max={50} />
        </Field>
        <Field label="Marks (error)" error="At most 100.">
          <NumberInput defaultValue={120} max={100} />
        </Field>
        <div className="grid content-start gap-3">
          <SegmentedControl
            aria-label="View"
            value={view}
            onValueChange={setView}
            options={[
              { value: "list", label: "List", icon: <List aria-hidden /> },
              { value: "grid", label: "Grid", icon: <LayoutGrid aria-hidden /> },
            ]}
          />
          <SegmentedControl
            aria-label="Range"
            size="sm"
            fullWidth
            defaultValue="week"
            options={[
              { value: "day", label: "Day" },
              { value: "week", label: "Week" },
              { value: "month", label: "Month" },
              { value: "term", label: "Term" },
            ]}
          />
        </div>
      </Demo>

      <Demo title="SearchInput and TagInput" className="grid w-full gap-4 sm:grid-cols-2">
        <div className="grid gap-1">
          <SearchInput value={search} onValueChange={setSearch} placeholder="Search students" label="Search students" debounceMs={200} />
          <p className="text-caption text-ink-3">Searching for: {search || "—"}</p>
        </div>
        <Field label="Invite by email" hint="Press Enter or comma after each address.">
          <TagInput
            value={tags}
            onValueChange={setTags}
            maxTags={8}
            validate={(t) => (t.length < 2 ? "Too short." : null)}
            placeholder="name@school.edu"
          />
        </Field>
      </Demo>

      <Demo title="Date and time" className="grid w-full gap-4 sm:grid-cols-2">
        <Field label="Due date" hint="Native date picker on phones.">
          <DatePicker value={date} onValueChange={setDate} min={new Date()} clearable />
        </Field>
        <Field label="Start time">
          <TimePicker defaultValue="18:00" />
        </Field>
        <Field label="Class starts" required className="sm:col-span-2">
          <DateTimePicker value={when} onValueChange={setWhen} dateLabel="Class date" timeLabel="Start time" timeZoneNote="Times are in Asia/Kolkata (IST)." />
        </Field>
        <Field label="Disabled date" disabled>
          <DatePicker disabled />
        </Field>
      </Demo>

      <Demo title="FileDropzone" note="Validation and progress UI only; uploads are the caller's job.">
        <UploadDemo />
      </Demo>
    </DemoSection>
  );
}
