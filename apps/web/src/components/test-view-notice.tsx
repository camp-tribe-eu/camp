import { SITE_MODE, type SiteMode } from "@/lib/environment";

// CAMP-444 (owner decision 22.11.2026): while the site is closed, every
// rental page shows everything we hold about camper rental, and says so.
//
// TODO(CAMP-534, PR #666): in public mode only companies that consented are
// listed (`mayShowProvider`). Until #666 is on main this gates on the site
// mode alone: closed means test view, public means no notice.
export default function TestViewNotice({ mode = SITE_MODE }: { mode?: SiteMode }) {
  if (mode === "public") return null;
  return (
    <p
      role="note"
      data-testid="test-view-notice"
      className="mt-3 rounded-card border border-line-2 bg-surface p-3 text-sm text-ink-2"
    >
      <strong className="text-heading">Test view</strong> — companies shown here
      have not yet agreed to be listed.
    </p>
  );
}
