import { DemoSection, Demo } from "../_components/demo";

const COLOR_GROUPS: { title: string; tokens: { name: string; fg?: string }[] }[] = [
  { title: "Surfaces", tokens: [{ name: "bg" }, { name: "surface" }, { name: "surface-2" }, { name: "overlay" }, { name: "scrim" }] },
  { title: "Ink", tokens: [{ name: "ink" }, { name: "ink-2" }, { name: "ink-3" }, { name: "ink-inverse" }] },
  { title: "Lines", tokens: [{ name: "line" }, { name: "line-strong" }] },
  {
    title: "Accent (brand)",
    tokens: [
      { name: "accent", fg: "accent-contrast" },
      { name: "accent-hover", fg: "accent-contrast" },
      { name: "accent-soft", fg: "accent-ink" },
      { name: "accent-ink" },
      { name: "accent-contrast" },
    ],
  },
  {
    title: "Status",
    tokens: [
      { name: "success" },
      { name: "success-soft", fg: "success" },
      { name: "warning" },
      { name: "warning-soft", fg: "warning" },
      { name: "danger", fg: "danger-contrast" },
      { name: "danger-soft", fg: "danger" },
      { name: "info" },
      { name: "info-soft", fg: "info" },
    ],
  },
  { title: "Data (charts)", tokens: [1, 2, 3, 4, 5, 6].map((n) => ({ name: `data-${n}` })) },
];

const TYPE = [
  { cls: "text-display font-display", label: "Display", sample: "Good morning, Priya" },
  { cls: "text-h1 font-display", label: "H1", sample: "Classes to review" },
  { cls: "text-h2 font-display", label: "H2", sample: "Waiting for your reply" },
  { cls: "text-h3 font-display", label: "H3", sample: "DSA Batch 7" },
  { cls: "text-h4 font-display", label: "H4", sample: "Graphs II: Bellman-Ford" },
  { cls: "text-body", label: "Body", sample: "Answer a few quick questions before Debrief writes the summary." },
  { cls: "text-small text-ink-2", label: "Small", sample: "2 items · oldest 1 d ago" },
  { cls: "text-caption text-ink-3", label: "Caption", sample: "Recorded, not shared yet" },
  { cls: "eyebrow", label: "Eyebrow", sample: "Next 7 days" },
  { cls: "font-mono tabular", label: "Mono", sample: "2:00 PM · 45 min · 24:40" },
];

export function TokensSection() {
  return (
    <DemoSection id="tokens" title="Tokens" description="Semantic colours, type, radii and elevation. Switch theme and brand above to see them change.">
      {COLOR_GROUPS.map((group) => (
        <Demo key={group.title} title={group.title} className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))]">
          {group.tokens.map((t) => (
            <div key={t.name} className="grid gap-1.5">
              <div
                className="grid h-14 place-items-center rounded-sm border border-line text-caption font-semibold"
                style={{ background: `var(--${t.name})`, color: t.fg ? `var(--${t.fg})` : undefined }}
              >
                {t.fg ? "Aa" : null}
              </div>
              <code className="font-mono text-caption text-ink-2">{t.name}</code>
            </div>
          ))}
        </Demo>
      ))}
      <Demo title="Type scale" className="grid gap-3">
        {TYPE.map((t) => (
          <div key={t.label} className="grid grid-cols-[80px_minmax(0,1fr)] items-baseline gap-3 max-sm:grid-cols-1 max-sm:gap-0.5">
            <span className="text-caption text-ink-3">{t.label}</span>
            <span className={t.cls}>{t.sample}</span>
          </div>
        ))}
      </Demo>
      <Demo title="Radii and elevation">
        {(["xs", "sm", "md", "lg", "xl"] as const).map((r) => (
          <div key={r} className="grid justify-items-center gap-1.5">
            <div className="size-16 border border-line-strong bg-surface-2" style={{ borderRadius: `var(--radius-${r})` }} />
            <code className="font-mono text-caption text-ink-2">rounded-{r}</code>
          </div>
        ))}
        {(["xs", "sm", "md", "lg"] as const).map((s) => (
          <div key={s} className="grid justify-items-center gap-1.5">
            <div className="size-16 rounded-md bg-surface" style={{ boxShadow: `var(--elev-${s})` }} />
            <code className="font-mono text-caption text-ink-2">shadow-{s}</code>
          </div>
        ))}
      </Demo>
    </DemoSection>
  );
}
