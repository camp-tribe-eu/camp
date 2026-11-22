// CAMP-444: where partner data will go. We hold no prices and no
// availability, so the state says that and shows no number.
export default function PartnerPlaceholder({
  what = "Prices and availability",
}: {
  what?: string;
}) {
  return (
    <p
      data-testid="partner-placeholder"
      className="rounded-card border border-dashed border-line-2 p-3 text-sm text-ink-2"
    >
      {what}: after the partner connection. We do not hold them yet.
    </p>
  );
}
