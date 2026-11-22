import type { ReactNode } from "react";

import { AMENITY_ICONS } from "@/components/amenity-list";
import type { ServiceKind } from "@/lib/route-services";

/**
 * Значки видів сервісу на етапі маршруту — CAMP-443/27.
 *
 * 🔴 НАЯВНІ ЗНАЧКИ ВЖИТО ТАМ, ДЕ ВОНИ Є: електрика, вода, зливна яма й
 * туалет беруться з `AMENITY_ICONS` (CAMP-453), а не малюються вдруге.
 * Решта п'ять видів (пальне, продукти, їжа, нічліг, сервісна зона) у
 * сайті значка не мали; вони намальовані тією самою мовою — сітка 24,
 * лінія 1.6, `currentColor`, без заливки.
 *
 * 🔴 `Record<ServiceKind, …>`: новий вид сервісу не скомпілюється, доки
 * йому не дадуть значка, — а не з'явиться в переліку голим.
 */
const ICON = (d: string, extra?: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
    focusable="false"
  >
    <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    {extra}
  </svg>
);

export const SERVICE_ICONS: Readonly<Record<ServiceKind, ReactNode>> = {
  fuel: ICON(
    "M6 20.5V5.5A1.5 1.5 0 0 1 7.5 4h6A1.5 1.5 0 0 1 15 5.5v15M4.5 20.5h11M6 9.5h9M15 10h1.5a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 0 3 0V9l-2.5-2.5",
  ),
  charging: AMENITY_ICONS.electricity,
  water: AMENITY_ICONS.water,
  dump: AMENITY_ICONS.greyWater,
  groceries: ICON(
    "M3.5 9.5h17l-1.8 9.2a1.8 1.8 0 0 1-1.8 1.5H7.1a1.8 1.8 0 0 1-1.8-1.5ZM8 9.5l3-5M16 9.5l-3-5",
  ),
  food: ICON("M7 3.5v6a2 2 0 0 0 2 2v9M11 3.5v6a2 2 0 0 1-2 2M16.5 20.5v-17c-2 1.5-3 4-3 7h3"),
  shelter: ICON(
    "M3.5 18.5v-11M3.5 14.5h17v4M20.5 14.5v-3a2.5 2.5 0 0 0-2.5-2.5h-7v5.5",
    <circle cx="7" cy="11.5" r="1.7" />,
  ),
  rest_area: AMENITY_ICONS.toilets,
  service_area: ICON(
    "M3.5 9h17L19 4.5H5ZM5.5 9v11.5h13V9M10 20.5v-5h4v5",
  ),
};

/** Рамка значка в рядку сервісу: 20px, колір заголовка, не озвучується. */
export function ServiceIcon({ kind }: { kind: ServiceKind }) {
  return (
    <span
      className="h-5 w-5 shrink-0 text-heading [&>svg]:h-full [&>svg]:w-full"
      aria-hidden="true"
      data-testid={`service-icon-${kind}`}
    >
      {SERVICE_ICONS[kind]}
    </span>
  );
}
