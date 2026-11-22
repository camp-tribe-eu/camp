import type { AboutFigure } from '@/lib/about-figures';

// CAMP-445/6 — the numbers strip under the /about banner. No figures, no
// strip: an empty row of zeros would be a statement we cannot stand behind.
export function AboutFigures({ figures }: { figures: readonly AboutFigure[] }) {
  if (figures.length === 0) return null;
  return (
    <dl
      className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4"
      data-testid="about-figures"
    >
      {figures.map((f) => (
        <div
          key={f.key}
          className="flex flex-col rounded-card border border-line-2 bg-surface p-4 text-center"
          data-figure={f.key}
        >
          {/* <dt> first (valid <dl>); flex order puts the number on top. */}
          <dt className="order-2 mt-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-2">
            {f.label}
          </dt>
          <dd className="order-1 text-3xl font-bold leading-tight text-heading">
            {f.value.toLocaleString('en-GB')}
          </dd>
        </div>
      ))}
    </dl>
  );
}
