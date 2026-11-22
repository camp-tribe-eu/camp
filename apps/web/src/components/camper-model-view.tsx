import Link from "next/link";
import Day from "@/components/day";
import PartnerPlaceholder from "@/components/partner-placeholder";
import TestViewNotice from "@/components/test-view-notice";
import { CamperTypeIcon } from "@/components/camper-type-icon";
import { countryName } from "@/lib/api";
import { jsonLdProps } from "@/lib/jsonld";
import { companyHref } from "@/lib/rental-dates";
import { heldSpecs, publishedCountries, type CamperModel } from "@/lib/rental-models";
import { providerPath } from "@/lib/provider-jsonld";

// CAMP-444 (444/21): the body of a camper model page, apart from the route
// so a test can read the HTML it renders. Only data we hold goes in here.
export default function CamperModelView({
  m,
  graph,
}: {
  m: CamperModel;
  graph?: unknown;
}) {
  const v = m.vehicle;
  const specs = heldSpecs(v);
  const site = companyHref(m.website);
  return (
    <main className="mx-auto max-w-wrap px-4 pb-12 pt-4 xl:px-6">
      {graph ? <script {...jsonLdProps(graph)} /> : null}
      <nav aria-label="Breadcrumb" className="text-sm text-ink-2">
        <Link className="underline" href={providerPath(m.providerSlug)}>
          ← {m.providerName}
        </Link>
      </nav>
      <TestViewNotice />

      <header className="mt-6 flex items-center gap-4">
        {v.camper_type_slug && (
          <CamperTypeIcon slug={v.camper_type_slug} className="h-10 w-20 shrink-0 text-heading" />
        )}
        <div>
          <h1 className="text-3xl text-heading">{v.name}</h1>
          <p className="text-ink-2">
            {m.providerName}
            {v.camper_type_name && <> · {v.camper_type_name}</>}
          </p>
        </div>
      </header>

      <section className="mt-8" aria-labelledby="specs">
        <h2 id="specs" className="text-xl text-heading">Specifications</h2>
        {specs.length > 0 ? (
          <dl className="mt-3 grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-1" data-testid="model-specs">
            {specs.map((s) => (
              <div key={s.label} className="contents">
                <dt className="text-ink-2">{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-3 text-ink-2">The company lists no specifications we hold.</p>
        )}
        {v.camper_type_said && (
          <p className="mt-3 text-sm text-ink-2" data-testid="model-type-said">
            The company describes it as: {v.camper_type_said}
            {v.camper_type_checked_on && (
              <>
                , read <Day value={v.camper_type_checked_on} />
              </>
            )}
            .
          </p>
        )}
        {v.source_checked_on && (
          <p className="mt-1 text-sm text-ink-2" data-testid="model-source">
            Read{" "}
            {v.source_url ? (
              <a className="underline" href={v.source_url} target="_blank" rel="noopener noreferrer nofollow">
                <Day value={v.source_checked_on} />
              </a>
            ) : (
              <Day value={v.source_checked_on} />
            )}{" "}
            from the company&rsquo;s own site.
          </p>
        )}
      </section>

      <section className="mt-8" aria-labelledby="where">
        <h2 id="where" className="text-xl text-heading">Where and how to book</h2>
        <p className="mt-2 text-ink-2" data-testid="model-countries">
          {m.providerName} gives out vehicles in{" "}
          {publishedCountries(m.countries).map((c) => countryName(c)).join(", ")}
          {m.sourceCheckedOn && (
            <>
              ; read{" "}
              {m.sourceUrl ? (
                <a className="underline" href={m.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">
                  <Day value={m.sourceCheckedOn} />
                </a>
              ) : (
                <Day value={m.sourceCheckedOn} />
              )}{" "}
              from the company&rsquo;s own site
            </>
          )}
          . Depot addresses are not held yet.
        </p>
        {site && (
          <p className="mt-2">
            <a className="underline" href={site} target="_blank" rel="noopener noreferrer nofollow">
              {m.providerName} website
            </a>{" "}
            · <Link className="underline" href={providerPath(m.providerSlug)}>all about the company</Link>
          </p>
        )}
      </section>

      <section className="mt-8">
        <PartnerPlaceholder />
      </section>
    </main>
  );
}
