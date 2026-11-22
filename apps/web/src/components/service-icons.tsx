import type { ReactElement, ReactNode } from "react";

import { AMENITY_ICONS } from "./amenity-list";
import type { SortKey } from "@/lib/rental-providers";

// CAMP-444/10, /20 — значки послуг прокату й варіантів сортування.
//
// 🔴 ОДНА КАРТА НА ВСЕ. Послуга → значок живе лише тут; сторінка каталогу
// її читає, а не малює власні. Значки зручностей кемпінгу беруться з
// `AMENITY_ICONS` (собака для «pets allowed»), решта — малі лінійні
// значки тієї ж мови: viewBox 24, лінія 1.6, `currentColor`, без заливки.
//
// 🔴 НІКОЛИ НЕ ХИБНИЙ. Послуга, для якої немає придатного значка, отримує
// нейтральну крапку (`NEUTRAL`), а не «найближчий за змістом»: дитяче
// крісло з силуетом авто чи «young driver» зі щитом сказали б читачеві
// щось не те. Той самий нейтральний значок — єдиний, що повторюється;
// тест вимагає, щоб усі решта були різними.
//
// Значки `aria-hidden`: назва послуги завжди поруч текстом.

const draw = (d: string, extra?: ReactNode) => (
  <>
    <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    {extra}
  </>
);

export const NEUTRAL: ReactNode = <circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />;

const SVC: Record<string, ReactNode> = {
  unlimited_km: draw("M12 12c-1.6-2.4-3-3.5-4.8-3.5a3.5 3.5 0 0 0 0 7c1.8 0 3.2-1.1 4.8-3.5s3-3.5 4.8-3.5a3.5 3.5 0 0 1 0 7c-1.8 0-3.2-1.1-4.8-3.5Z"),
  one_way: draw("M4 12h15M14 7l5 5-5 5"),
  bedding: draw("M3.5 18.5V6M3.5 15h17v3.5M20.5 15v-3a2.5 2.5 0 0 0-2.5-2.5h-6.5V15", <circle cx="7.3" cy="11.5" r="1.7" />),
  bike_rack: draw("M7 17.5 10.5 10h5l1.5 7.5M10.5 10 9 7.5H7M14 7.5h2.5", <><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /></>),
  winter_tyres: draw("M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.7 12 6.5l2.5-1.8M9.5 19.3 12 17.5l2.5 1.8"),
  excess_reduction: draw("M12 3.5 5 6v5.5c0 4.3 2.8 7.4 7 9 4.2-1.6 7-4.7 7-9V6Z M9 12l2.3 2.3L15.5 10"),
  additional_driver: draw("M4 19.5a5.5 5.5 0 0 1 11 0M18 8v6M15 11h6", <circle cx="9.5" cy="8" r="3.3" />),
  airport_transfer: draw("M21 4 3 11l6.5 2.5L12 20l2-5.5L21 4Z"),
  awning: draw("M3.5 9 6 4.5h12L20.5 9ZM3.5 9a2.8 2.8 0 0 0 5.6 0 2.8 2.8 0 0 0 5.8 0 2.8 2.8 0 0 0 5.6 0M12 12.5v8"),
  camping_table_chairs: draw("M4 9.5h16M7 9.5v10M17 9.5v10M12 9.5v3"),
  gps: draw("M12 3 5.5 20.5 12 16.5l6.5 4Z"),
  cleaning_service: draw("M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4L4.5 10.8 10.2 9ZM19 16.5v4M17 18.5h4"),
  kitchen_kit: draw("M5 10h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3ZM3.5 10h17M9 6.5c0-1 1-1 1-2M14 6.5c0-1 1-1 1-2"),
  roadside_assistance: draw("M14.7 6.3a4 4 0 0 0-5 5L4 17l3 3 5.7-5.7a4 4 0 0 0 5-5l-2.4 2.4-2.6-.6-.6-2.6Z"),
  pets_allowed: AMENITY_ICONS.dogFriendly,
};

/** Послуги без придатного значка — нейтральна крапка, а не хибний значок. */
export const NEUTRAL_SERVICES = [
  "child_seat",
  "delivery_to_renter",
  "snow_chains",
  "tow_bar",
  "windshield_tyre_protection",
] as const;

const frame = (inner: ReactNode, size: number) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" focusable="false" className="shrink-0">
    {inner}
  </svg>
);

/** Значок послуги за кодом. Невідомий код — нейтральна крапка. */
export function ServiceIcon({ code, size = 20 }: { code: string; size?: number }) {
  const icon = SVC[code];
  if (!icon) return frame(NEUTRAL, size);
  // Значок зручностей — вже `<svg>`; витягуємо його вміст, щоб рамка була одна.
  return frame(isSvg(icon) ? icon.props.children : icon, size);
}

function isSvg(n: ReactNode): n is ReactElement<{ children: ReactNode }> {
  return typeof n === "object" && n !== null && "type" in n && n.type === "svg";
}

/** Лише для тесту: чи має послуга власний значок. */
export const hasOwnServiceIcon = (code: string) => code in SVC;

const SORT: Record<SortKey, ReactNode> = {
  name: draw("M3.5 17.5 7 8l3.5 9.5M4.8 14.5h4.4M16 5v13.5M16 18.5l-2.8-2.8M16 18.5l2.8-2.8M20.5 6h-2"),
  depots: draw("M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21Z", <circle cx="12" cy="9.5" r="2.5" />),
  fleet: draw("M3.5 10.5h6.5v6.5H3.5ZM14 10.5h6.5v6.5H14ZM8.7 4.5h6.6V10H8.7Z"),
  oldest: draw("M12 7.5V12l3 2", <circle cx="12" cy="12" r="8.5" />),
};

/** Значок варіанта сортування. */
export const SortIcon = ({ sort }: { sort: SortKey }) => frame(SORT[sort], 18);
