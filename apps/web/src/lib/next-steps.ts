import type { GridBannerItem } from "@/components/grid-banner";
import { getRoutes, spelledCount } from "@/lib/routes";

/**
 * CAMP-441: the two feature cards under the pages that had none (/plan,
 * /search, the two calculators, /camping/winter). Same cards as /tools.
 *
 * 🔴 THE ROUTE COUNT IS COUNTED, NOT WRITTEN (as on /search): an editor adds
 * a thirteenth route and the card follows. If the routes cannot be read the
 * card says no number rather than failing the page.
 *
 * 🔴 None of these pages is /routes or /guides, so the pair never points back
 * at the page that carries it.
 */
export async function nextSteps(): Promise<
  readonly [GridBannerItem, GridBannerItem]
> {
  const count = await getRoutes()
    .then((r) => r.length)
    .catch(() => null);
  const lead =
    count === null
      ? "Routes"
      : `${spelledCount(count).replace(/^./, (c) => c.toUpperCase())} routes`;
  return [
    {
      image: { src: "/banners/routes.webp" },
      heading: "Road trips",
      text: `${lead} across Europe with the campsites, motorhome parks and services along them.`,
      cta: { href: "/routes", label: "See the routes" },
    },
    {
      image: { src: "/banners/guides.webp" },
      heading: "Guides",
      text: "Packing, driving, overnight rules and the small print of camping in Europe.",
      cta: { href: "/guides", label: "Read the guides" },
    },
  ];
}
