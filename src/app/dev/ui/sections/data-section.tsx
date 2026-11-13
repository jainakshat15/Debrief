"use client";

import { useMemo, useState } from "react";
import { Archive, Eye, Mail, Share2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { BarChart } from "@/components/ui/bar-chart";
import { Button } from "@/components/ui/button";
import { CalendarAgenda } from "@/components/ui/calendar-agenda";
import { CalendarMonth } from "@/components/ui/calendar-month";
import type { CalendarEvent } from "@/components/ui/calendar-utils";
import { CalendarWeek } from "@/components/ui/calendar-week";
import { DataTable, type ColumnDef, type SortState } from "@/components/ui/data-table";
import { DonutChart } from "@/components/ui/donut-chart";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar } from "@/components/ui/filter-bar";
import { LineChart } from "@/components/ui/line-chart";
import { List, ListItem } from "@/components/ui/list";
import { Sparkline } from "@/components/ui/sparkline";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableContainer,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Demo, DemoSection } from "../_components/demo";

/** Fixed "now" so server and client render the same thing. */
const NOW = new Date(2026, 10, 14, 11, 20);
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);

interface StudentRow {
  id: string;
  name: string;
  batch: string;
  attendance: number;
  lastActive: Date;
  status: "on-track" | "behind" | "new";
  trend: number[];
}

const STUDENTS: StudentRow[] = [
  { id: "s1", name: "Aarav Patel", batch: "DSA Batch 7", attendance: 96, lastActive: at(14, 9), status: "on-track", trend: [80, 85, 90, 92, 96] },
  { id: "s2", name: "Diya Sharma", batch: "DSA Batch 7", attendance: 64, lastActive: at(10, 18), status: "behind", trend: [90, 82, 75, 70, 64] },
  { id: "s3", name: "Kabir Singh", batch: "JEE Physics B3", attendance: 71, lastActive: at(12, 20), status: "behind", trend: [60, 66, 70, 74, 71] },
  { id: "s4", name: "Sneha Iyer", batch: "JEE Physics B3", attendance: 88, lastActive: at(13, 16), status: "on-track", trend: [85, 87, 86, 89, 88] },
  { id: "s5", name: "Rohan Gupta", batch: "Advanced", attendance: 100, lastActive: at(14, 8), status: "new", trend: [100, 100] },
  { id: "s6", name: "Meera Nair", batch: "Advanced", attendance: 92, lastActive: at(11, 12), status: "on-track", trend: [88, 90, 93, 91, 92] },
];

const STATUS: Record<StudentRow["status"], { label: string; tone: "success" | "warning" | "info" }> = {
  "on-track": { label: "On track", tone: "success" },
  behind: { label: "Falling behind", tone: "warning" },
  new: { label: "New", tone: "info" },
};

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });

const COLUMNS: ColumnDef<StudentRow>[] = [
  {
    id: "name",
    header: "Student",
    sortValue: (r) => r.name,
    cell: (r) => (
      <span className="inline-flex items-center gap-2.5">
        <Avatar name={r.name} size="sm" decorative />
        {r.name}
      </span>
    ),
  },
  { id: "batch", header: "Batch", sortValue: (r) => r.batch, cell: (r) => r.batch },
  {
    id: "attendance",
    header: "Attendance",
    align: "right",
    sortValue: (r) => r.attendance,
    cell: (r) => (
      <span className="inline-flex items-center gap-2">
        <Sparkline values={r.trend} label={`${r.name} attendance trend`} width={56} height={18} area={false} />
        <span className="tabular">{r.attendance}%</span>
      </span>
    ),
  },
  { id: "lastActive", header: "Last active", sortValue: (r) => r.lastActive, cell: (r) => dateFmt.format(r.lastActive), hideOnMobile: true },
  {
    id: "status",
    header: "Status",
    sortValue: (r) => r.status,
    cell: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>,
  },
];

const EVENTS: CalendarEvent[] = [
  { id: "e1", title: "Dijkstra practice clinic", start: at(14, 14), end: at(14, 14, 45), tone: "accent", subtitle: "DSA Batch 7" },
  { id: "e2", title: "Graphs II: Bellman-Ford", start: at(19, 18), end: at(19, 19), tone: "accent", subtitle: "DSA Batch 7" },
  { id: "e3", title: "Kinematics doubt session", start: at(14, 14, 15), end: at(14, 15, 30), tone: "info", subtitle: "JEE Physics B3" },
  { id: "e4", title: "Quiz due: Shortest paths", start: at(16, 0, 19), end: at(16, 0, 40), tone: "warning", subtitle: "DSA Batch 7", status: "Due" },
  { id: "e5", title: "Rotational motion", start: at(11, 9), end: at(11, 10, 30), tone: "info", subtitle: "JEE Physics B3", status: "Recorded" },
  { id: "e6", title: "Mock test review", start: at(12, 17), end: at(12, 18), tone: "data-4", subtitle: "Advanced" },
  { id: "e7", title: "Parent check-in", start: at(14, 9), end: at(14, 9, 30), tone: "neutral" },
  { id: "e8", title: "Heaps recap", start: at(14, 17), end: at(14, 18), tone: "accent", subtitle: "DSA Batch 7" },
  { id: "e9", title: "Extra lab", start: at(14, 19), end: at(14, 20), tone: "success" },
  { id: "e10", title: "Graph theory live", start: at(13, 10), end: at(13, 11, 30), tone: "danger", status: "Live" },
];

const BATCH_OPTIONS = [
  { value: "DSA Batch 7", label: "DSA Batch 7", count: 2 },
  { value: "JEE Physics B3", label: "JEE Physics B3", count: 2 },
  { value: "Advanced", label: "Advanced", count: 2 },
];
const STATUS_OPTIONS = [
  { value: "on-track", label: "On track" },
  { value: "behind", label: "Falling behind" },
  { value: "new", label: "New" },
];
const SORT_OPTIONS = [
  { value: "name", label: "Name" },
  { value: "attendance", label: "Lowest attendance" },
  { value: "recent", label: "Recently active" },
];

function StudentsTableDemo() {
  const [query, setQuery] = useState("");
  const [batches, setBatches] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>([]);
  const [order, setOrder] = useState("name");
  const [selected, setSelected] = useState<string[]>([]);
  const [lastAction, setLastAction] = useState<string>("");

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = STUDENTS.filter(
      (s) =>
        (!q || s.name.toLowerCase().includes(q)) &&
        (batches.length === 0 || batches.includes(s.batch)) &&
        (status.length === 0 || status.includes(s.status)),
    );
    return [...filtered].sort((a, b) =>
      order === "attendance" ? a.attendance - b.attendance : order === "recent" ? b.lastActive.getTime() - a.lastActive.getTime() : a.name.localeCompare(b.name),
    );
  }, [query, batches, status, order]);

  return (
    <div className="grid w-full min-w-0 gap-3">
      <FilterBar
        search={{ value: query, onValueChange: setQuery, placeholder: "Search students", label: "Search students" }}
        filters={[
          { id: "batch", label: "Batch", options: BATCH_OPTIONS, value: batches, onChange: setBatches },
          { id: "status", label: "Status", options: STATUS_OPTIONS, value: status, onChange: setStatus, multiple: false },
        ]}
        sort={{ value: order, options: SORT_OPTIONS, onChange: setOrder }}
        onClearAll={() => setQuery("")}
        resultLabel={`${rows.length} ${rows.length === 1 ? "student" : "students"}`}
        actions={<Button variant="primary">Invite students</Button>}
      />
      <DataTable
        data={rows}
        columns={COLUMNS}
        getRowId={(r) => r.id}
        getRowLabel={(r) => r.name}
        caption="Students in your batches"
        captionHidden
        selectable
        selectedIds={selected}
        onSelectionChange={setSelected}
        bulkActions={(sel) => (
          <Button size="sm" variant="secondary" iconLeft={<Mail aria-hidden />} onClick={() => setLastAction(`Message ${sel.length} students`)}>
            Message {sel.length}
          </Button>
        )}
        rowActions={(r) => [
          { label: "View profile", icon: <Eye aria-hidden />, onSelect: () => setLastAction(`View ${r.name}`) },
          { label: "Send message", icon: <Mail aria-hidden />, onSelect: () => setLastAction(`Message ${r.name}`) },
          { label: "Remove from batch", icon: <Archive aria-hidden />, tone: "danger", onSelect: () => setLastAction(`Remove ${r.name}`) },
        ]}
        onRowClick={(r) => setLastAction(`Open ${r.name}`)}
        emptyState={
          <EmptyState
            title="No students match"
            description="Try a different name or clear the filters."
            action={
              <Button
                onClick={() => {
                  setQuery("");
                  setBatches([]);
                  setStatus([]);
                }}
              >
                Clear filters
              </Button>
            }
          />
        }
      />
      <p className="text-caption text-ink-3" aria-live="polite">
        {lastAction ? `Last action: ${lastAction}` : "Click a row, a checkbox or the row menu."}
      </p>
    </div>
  );
}

function SortedTableDemo() {
  const [sort, setSort] = useState<SortState | null>({ columnId: "attendance", direction: "asc" });
  return (
    <DataTable
      data={STUDENTS.slice(0, 4)}
      columns={COLUMNS.filter((c) => c.id !== "status")}
      getRowId={(r) => r.id}
      sort={sort}
      onSortChange={setSort}
      caption={`Sorted by ${sort ? `${sort.columnId} (${sort.direction === "asc" ? "ascending" : "descending"})` : "nothing"}`}
      stickyHeader
      maxHeight={220}
      mobileCard={(r) => (
        <div className="grid gap-1">
          <span className="font-semibold">{r.name}</span>
          <span className="text-ink-2">
            {r.batch} · {r.attendance}% attendance
          </span>
        </div>
      )}
    />
  );
}

function CalendarsDemo() {
  const [picked, setPicked] = useState("Nothing chosen yet.");
  const weekStart = new Date(2026, 10, 9);
  return (
    <>
      <Demo title="CalendarMonth" note="Chips per day with +N more; phones show dots and the selected day's list." className="block">
        <CalendarMonth
          month={NOW}
          today={NOW}
          events={EVENTS}
          locale="en-IN"
          onEventClick={(e) => setPicked(`Event: ${e.title}`)}
          onDayClick={(d) => setPicked(`Day: ${d.toDateString()}`)}
        />
      </Demo>
      <Demo title="CalendarWeek" note="Overlapping events side by side; the red line is now; slots are buttons. Phones: one day at a time." className="block">
        <CalendarWeek
          weekStart={weekStart}
          events={EVENTS}
          now={NOW}
          locale="en-IN"
          startHour={8}
          endHour={21}
          onEventClick={(e) => setPicked(`Event: ${e.title}`)}
          onSlotClick={(d) => setPicked(`Slot: ${d.toLocaleString("en-IN")}`)}
        />
      </Demo>
      <Demo title="CalendarAgenda" note="Day-by-day list with row actions." className="block">
        <CalendarAgenda
          events={EVENTS}
          from={new Date(2026, 10, 11)}
          days={10}
          today={NOW}
          locale="en-IN"
          onEventClick={(e) => setPicked(`Event: ${e.title}`)}
          renderActions={(e) =>
            e.id === "e1" ? (
              <Button size="sm" variant="primary" onClick={() => setPicked("Start class")}>
                Start class
              </Button>
            ) : null
          }
        />
      </Demo>
      <Demo title="CalendarAgenda — empty">
        <CalendarAgenda events={[]} today={NOW} locale="en-IN" />
      </Demo>
      <p className="text-caption text-ink-3" aria-live="polite">
        {picked}
      </p>
    </>
  );
}

export function DataSection() {
  return (
    <DemoSection id="data" title="Data" description="Tables, lists, filters, calendars and charts. Everything renders data passed in; no fetching.">
      <Demo title="DataTable" note="Search, filters, sort, selection with bulk actions, row menu and row click. Under 640px rows become cards." className="block">
        <StudentsTableDemo />
      </Demo>
      <Demo title="DataTable — controlled sort, sticky header, custom phone card" className="block">
        <SortedTableDemo />
      </Demo>
      <Demo title="DataTable — loading" className="block">
        <DataTable data={[] as StudentRow[]} columns={COLUMNS} getRowId={(r) => r.id} loading loadingRows={3} selectable />
      </Demo>
      <Demo title="DataTable — empty (default copy)" className="block">
        <DataTable data={[] as StudentRow[]} columns={COLUMNS} getRowId={(r) => r.id} />
      </Demo>
      <Demo title="DataTable — error" className="block">
        <DataTable data={STUDENTS} columns={COLUMNS} getRowId={(r) => r.id} error={{ title: "We couldn't load students", onRetry: () => undefined }} />
      </Demo>

      <Demo title="Table primitives" note="A comparison grid: stays a table on phones, scrolls sideways with the first column pinned." className="block">
        <TableContainer stickyFirstColumn>
          <Table className="min-w-[560px]">
            <TableCaption>Marks by quiz (out of 10)</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead align="right">Quiz 1</TableHead>
                <TableHead align="right">Quiz 2</TableHead>
                <TableHead align="right">Quiz 3</TableHead>
                <TableHead align="right">Average</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {STUDENTS.slice(0, 4).map((s, i) => (
                <TableRow key={s.id}>
                  <TableCell className="font-semibold">{s.name}</TableCell>
                  <TableCell numeric>{6 + (i % 4)}</TableCell>
                  <TableCell numeric>{9 - i}</TableCell>
                  <TableCell numeric>{7 + (i % 3)}</TableCell>
                  <TableCell numeric>{((6 + (i % 4) + 9 - i + 7 + (i % 3)) / 3).toFixed(1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>Batch average</TableCell>
                <TableCell numeric>7.5</TableCell>
                <TableCell numeric>7.5</TableCell>
                <TableCell numeric>8.0</TableCell>
                <TableCell numeric>7.7</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </TableContainer>
      </Demo>

      <Demo title="List / ListItem" note="divided (in a card), inset, card; link rows, button rows, trailing actions." className="grid w-full gap-5 md:grid-cols-2">
        <List>
          {STUDENTS.slice(0, 3).map((s) => (
            <ListItem
              key={s.id}
              leading={<Avatar name={s.name} decorative />}
              title={s.name}
              description={`Asked about heaps · ${s.batch}`}
              meta="2 h ago"
              trailing={
                <>
                  <Badge tone="accent">2 new</Badge>
                  <Button size="sm">Reply</Button>
                </>
              }
            />
          ))}
        </List>
        <List variant="inset">
          <ListItem href="/dev/ui#data" title="Graphs Deep-Dive" description="Recorded · summary ready" trailing={<Badge tone="success">Shared</Badge>} />
          <ListItem href="/dev/ui#data" title="Heaps and priority queues" description="Processing" trailing={<Badge tone="warning">Needs review</Badge>} selected />
          <ListItem onClick={() => undefined} title="Share with DSA Batch 7" leading={<Share2 aria-hidden className="size-4 text-ink-3" />} chevron />
        </List>
        <List variant="card" className="md:col-span-2">
          <ListItem title="Action items" description="Graphs Deep-Dive: BFS, DFS & Dijkstra · DSA Batch 7" trailing={<Badge tone="warning">Due Nov 16</Badge>} />
          <ListItem title="Warm-up quiz · Shortest paths" description="Before class · Graphs II" trailing={<Badge tone="info">5 marks</Badge>} />
        </List>
      </Demo>

      <CalendarsDemo />

      <Demo title="BarChart" className="grid w-full gap-6 md:grid-cols-2">
        <BarChart
          title="Attendance by batch"
          description="Last 4 weeks"
          info="Share of scheduled classes each student joined for at least 10 minutes."
          data={[
            { label: "DSA 7", value: 92 },
            { label: "JEE B3", value: 78 },
            { label: "Advanced", value: 85 },
            { label: "Foundations", value: 64 },
          ]}
          valueFormat={(v) => `${v}%`}
        />
        <BarChart
          title="Submissions per week"
          categories={["W1", "W2", "W3", "W4", "W5"]}
          series={[
            { id: "ontime", label: "On time", values: [18, 22, 19, 25, 24] },
            { id: "late", label: "Late", values: [4, 3, 6, 2, 3], color: "data-3" },
          ]}
        />
        <BarChart
          className="md:col-span-2"
          title="Questions asked by topic"
          horizontal
          data={[
            { label: "Dijkstra's algorithm", value: 34 },
            { label: "Heaps", value: 21 },
            { label: "Bellman-Ford and negative cycles", value: 12, color: "data-2" },
            { label: "Union-find", value: 5, color: "data-2" },
          ]}
        />
      </Demo>

      <Demo title="LineChart" className="grid w-full gap-6 md:grid-cols-2">
        <LineChart
          title="Quiz average"
          description="Per week, by batch"
          series={[
            { id: "dsa", label: "DSA Batch 7", points: ["W1", "W2", "W3", "W4", "W5", "W6"].map((x, i) => ({ x, y: [62, 68, 71, 70, 77, 81][i] ?? null })) },
            { id: "jee", label: "JEE Physics B3", points: ["W1", "W2", "W3", "W4", "W5", "W6"].map((x, i) => ({ x, y: [55, 58, null, 63, 61, 66][i] ?? null })) },
          ]}
          yFormat={(v) => `${v}%`}
        />
        <LineChart
          title="Active students"
          area
          series={[{ id: "active", label: "Active", points: Array.from({ length: 12 }, (_, i) => ({ x: `Nov ${i + 1}`, y: [30, 34, 33, 40, 42, 38, 45, 47, 44, 50, 52, 55][i] ?? 0 })) }]}
        />
      </Demo>

      <Demo title="DonutChart" className="grid w-full gap-6 md:grid-cols-2">
        <DonutChart
          title="Assignment status"
          data={[
            { label: "Graded", value: 42 },
            { label: "Waiting to grade", value: 13, color: "data-3" },
            { label: "Not submitted", value: 7, color: "neutral" },
          ]}
          centerCaption="submissions"
        />
        <DonutChart title="AI usage by feature" data={[{ label: "Summaries", value: 61 }, { label: "Quizzes", value: 24 }, { label: "Assistant", value: 15 }]} centerLabel="100%" centerCaption="of tokens" />
      </Demo>

      <Demo title="Sparkline" note="Inline trend for KPI tiles and table cells.">
        <span className="inline-flex items-center gap-2 text-small">
          Attendance <Sparkline values={[80, 85, 78, 90, 92, 96]} label="Attendance, last 6 classes" />
        </span>
        <span className="inline-flex items-center gap-2 text-small">
          Late work <Sparkline values={[2, 4, 3, 6, 7, 9]} label="Late submissions, last 6 weeks" tone="danger" />
        </span>
        <span className="inline-flex items-center gap-2 text-small">
          Flat <Sparkline values={[5, 5, 5, 5]} label="Flat series" tone="neutral" area={false} />
        </span>
      </Demo>
    </DemoSection>
  );
}
