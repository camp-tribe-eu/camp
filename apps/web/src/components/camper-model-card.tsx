import Link from "next/link";
import { CamperTypeIcon } from "@/components/camper-type-icon";
import { companyHref } from "@/lib/rental-dates";
import { heldSpecs, modelPath, type CamperModel } from "@/lib/rental-models";

// CAMP-444 (444/29): a camper model card — our type icon, the specs we
// hold, the company. No photo (companies' pictures are theirs) and no price.
export default function CamperModelCard({ m }: { m: CamperModel }) {
  const v = m.vehicle;
  const specs = heldSpecs(v);
  const site = companyHref(m.website);
  return (
    <li
      data-testid="model-card"
      className="grid grid-cols-[48px_minmax(0,1fr)] gap-x-3 rounded-card border border-line-2 bg-surface p-4 text-sm"
    >
      {v.camper_type_slug ? (
        <CamperTypeIcon slug={v.camper_type_slug} className="mt-1 h-6 w-12 text-heading" />
      ) : (
        <span />
      )}
      <span>
        <Link
          className="block text-base font-semibold text-heading underline"
          href={modelPath(m.providerSlug, v.slug)}
        >
          {v.name}
        </Link>
        <span className="text-ink-2">
          {[m.providerName, v.camper_type_name, ...specs.map((s) => `${s.label.toLowerCase()}: ${s.value}`)]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {site && (
          <>
            {" "}
            <a className="underline" href={site} target="_blank" rel="noopener noreferrer nofollow">
              company site
            </a>
          </>
        )}
      </span>
    </li>
  );
}
