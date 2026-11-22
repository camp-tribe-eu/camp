import type { GridBannerItem } from "@/components/grid-banner";

/**
 * CAMP-441: the two feature cards under the pages that had none (/plan,
 * /search, the two calculators, /camping/winter). Same cards and words as
 * /tools. 🔴 None of these pages is /routes or /guides, so the pair never
 * points back at the page that carries it.
 */
export const ROUTES_AND_GUIDES: readonly [GridBannerItem, GridBannerItem] = [
  {
    image: { src: "/banners/routes.webp" },
    heading: "Road trips",
    text: "Twelve routes across Europe with the campsites, motorhome parks and services along them.",
    cta: { href: "/routes", label: "See the routes" },
  },
  {
    image: { src: "/banners/guides.webp" },
    heading: "Guides",
    text: "Packing, driving, overnight rules and the small print of camping in Europe.",
    cta: { href: "/guides", label: "Read the guides" },
  },
];
