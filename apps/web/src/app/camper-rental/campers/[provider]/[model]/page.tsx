import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CamperModelView from "@/components/camper-model-view";
import { abs, breadcrumbList } from "@/lib/jsonld";
import { listModels, modelPath } from "@/lib/rental-models";
import { providerPath } from "@/lib/provider-jsonld";

// CAMP-444 (444/21, 444/29): one page per camper model, from the fleet rows
// we hold. Specs, the type the company states, the company link. No price,
// no availability, no photo — see PartnerPlaceholder.

type Params = { provider: string; model: string };

export async function generateStaticParams() {
  return (await listModels()).map((m) => ({
    provider: m.providerSlug,
    model: m.vehicle.slug,
  }));
}

async function find({ provider, model }: Params) {
  return (await listModels()).find(
    (m) => m.providerSlug === provider && m.vehicle.slug === model,
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const m = await find(await params);
  if (!m) return {};
  return {
    // Thin until partner data arrives: no price, no availability, and some
    // models have no specification at all. Not for the index yet.
    robots: { index: false, follow: true },
    title: `${m.vehicle.name} — ${m.providerName} camper`,
    description: `Specs of the ${m.vehicle.name} from ${m.providerName}, as the company lists them, with the date we read them.`,
  };
}

export default async function CamperModelPage({
  params,
}: {
  params: Promise<Params>;
}) {
  const m = await find(await params);
  if (!m) notFound();
  const v = m.vehicle;
  const path = modelPath(m.providerSlug, v.slug);

  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${abs(path)}#page`,
        url: abs(path),
        name: `${v.name} — ${m.providerName}`,
        breadcrumb: { "@id": `${abs(path)}#breadcrumb` },
      },
      (() => {
        const b: Record<string, unknown> = {
          ...breadcrumbList(
            [
              { name: "Renting a camper", path: "/camper-rental" },
              { name: m.providerName, path: providerPath(m.providerSlug) },
              { name: v.name, path },
            ],
            path,
          ),
        };
        delete b["@context"];
        return b;
      })(),
    ],
  };

  return <CamperModelView m={m} graph={graph} />;
}
