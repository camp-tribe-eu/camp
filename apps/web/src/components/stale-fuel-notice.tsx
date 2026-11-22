import { Block } from '@/components/layout';
import { FUEL, isStale, longDate } from '@/lib/fuel';

/**
 * 🔴 Одне попередження про застарілі ціни пального на кожній сторінці, що їх
 * друкує (калькулятор поїздки й планувальник): три тижні без свіжого бюлетеня —
 * сторінка каже про це сама, над цифрами. Умова `isStale` — тут, а не в кожному
 * викликачі, щоб один з них не забув її.
 */
export function StaleFuelNotice({ now }: { now: Date }) {
  if (!isStale(now)) return null;
  return (
    <Block
      as="p"
      measure="read"
      data-testid="stale-fuel"
      className="mt-6 rounded-card border border-amber bg-surface-2 p-4 text-ink"
    >
      <strong>These prices are out of date.</strong> They are from {longDate(FUEL.bulletinDate)}, and
      the European Commission has published newer ones since. Treat the fuel figures below as
      historical until this page is refreshed.
    </Block>
  );
}
