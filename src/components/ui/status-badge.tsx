import type { ReactNode } from "react";
import {
  Archive,
  Ban,
  CalendarClock,
  Check,
  CheckCheck,
  CircleAlert,
  CircleDashed,
  CircleOff,
  Clock,
  FileText,
  Loader,
  Mail,
  Send,
  Share2,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { Badge, type Tone } from "./badge";

export interface StatusStyle {
  tone: Tone;
  label: string;
  /** Icon shown before the label. Ignored when `dot` is set. */
  icon?: ReactNode;
  /** Show a dot instead of an icon; "pulse" animates it. */
  dot?: boolean | "pulse";
}

const i = "size-3.5";

/** Default mapping of status strings (any case, `_`/`-`/space separated) to tone, label and icon. */
export const DEFAULT_STATUS_MAP: Record<string, StatusStyle> = {
  scheduled: { tone: "info", label: "Scheduled", icon: <CalendarClock aria-hidden className={i} /> },
  upcoming: { tone: "info", label: "Upcoming", icon: <CalendarClock aria-hidden className={i} /> },
  live: { tone: "danger", label: "Live", dot: "pulse" },
  recording: { tone: "danger", label: "Recording", dot: "pulse" },
  joining: { tone: "info", label: "Joining", icon: <Loader aria-hidden className={i} /> },
  processing: { tone: "warning", label: "Processing", icon: <Loader aria-hidden className={i} /> },
  generating: { tone: "warning", label: "Generating", icon: <Sparkles aria-hidden className={i} /> },
  ready: { tone: "success", label: "Ready", icon: <Check aria-hidden className={i} /> },
  completed: { tone: "success", label: "Completed", icon: <CheckCheck aria-hidden className={i} /> },
  done: { tone: "success", label: "Done", icon: <CheckCheck aria-hidden className={i} /> },
  shared: { tone: "accent", label: "Shared", icon: <Share2 aria-hidden className={i} /> },
  draft: { tone: "neutral", label: "Draft", icon: <FileText aria-hidden className={i} /> },
  published: { tone: "accent", label: "Published", icon: <Send aria-hidden className={i} /> },
  archived: { tone: "neutral", label: "Archived", icon: <Archive aria-hidden className={i} /> },
  failed: { tone: "danger", label: "Failed", icon: <CircleAlert aria-hidden className={i} /> },
  error: { tone: "danger", label: "Error", icon: <CircleAlert aria-hidden className={i} /> },
  cancelled: { tone: "neutral", label: "Cancelled", icon: <Ban aria-hidden className={i} /> },
  canceled: { tone: "neutral", label: "Cancelled", icon: <Ban aria-hidden className={i} /> },
  pending: { tone: "warning", label: "Pending", icon: <Clock aria-hidden className={i} /> },
  submitted: { tone: "info", label: "Submitted", icon: <Send aria-hidden className={i} /> },
  graded: { tone: "success", label: "Graded", icon: <CheckCheck aria-hidden className={i} /> },
  late: { tone: "warning", label: "Late", icon: <Clock aria-hidden className={i} /> },
  overdue: { tone: "danger", label: "Overdue", icon: <TriangleAlert aria-hidden className={i} /> },
  missing: { tone: "danger", label: "Missing", icon: <CircleDashed aria-hidden className={i} /> },
  absent: { tone: "danger", label: "Absent", icon: <X aria-hidden className={i} /> },
  present: { tone: "success", label: "Present", icon: <Check aria-hidden className={i} /> },
  active: { tone: "success", label: "Active", dot: true },
  invited: { tone: "info", label: "Invited", icon: <Mail aria-hidden className={i} /> },
  disabled: { tone: "neutral", label: "Off", icon: <CircleOff aria-hidden className={i} /> },
  enabled: { tone: "success", label: "On", icon: <Check aria-hidden className={i} /> },
  on: { tone: "success", label: "On", icon: <Check aria-hidden className={i} /> },
  off: { tone: "neutral", label: "Off", icon: <CircleOff aria-hidden className={i} /> },
  paused: { tone: "warning", label: "Paused", icon: <Clock aria-hidden className={i} /> },
  expired: { tone: "neutral", label: "Expired", icon: <Clock aria-hidden className={i} /> },
};

/** Normalise a status key: lower case, `_`/`-`/spaces collapsed to single `_`. */
export function normaliseStatus(status: string): string {
  return status.trim().toLowerCase().replace(/[\s_-]+/g, "_");
}

/** "needs_review" → "Needs review". */
export function humaniseStatus(status: string): string {
  const words = status.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function resolveStatus(status: string, map?: Record<string, Partial<StatusStyle>>): StatusStyle {
  const key = normaliseStatus(status);
  const base = DEFAULT_STATUS_MAP[key] ?? { tone: "neutral" as const, label: humaniseStatus(status), dot: true };
  const override = map?.[key] ?? map?.[status];
  return override ? { ...base, ...override } : base;
}

export interface StatusBadgeProps {
  status: string;
  /** Override or extend the mapping, keyed by status. */
  map?: Record<string, Partial<StatusStyle>>;
  /** Override the label (e.g. "Due in 2 d"). */
  label?: ReactNode;
  size?: "sm" | "md";
  className?: string;
}

/** Maps a status string to a coloured badge with an icon or dot, so colour is never the only signal. */
export function StatusBadge({ status, map, label, size, className }: StatusBadgeProps) {
  const s = resolveStatus(status, map);
  return (
    <Badge
      data-status={normaliseStatus(status)}
      tone={s.tone}
      size={size}
      dot={s.dot}
      icon={s.dot ? undefined : s.icon}
      className={className}
    >
      {label ?? s.label}
    </Badge>
  );
}
