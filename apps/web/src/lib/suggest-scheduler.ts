import { MIN_LETTERS, type SuggestOutcome } from '@/lib/place-source';

// CAMP-441/15 — підказки в полі пошуку головної: КОЛИ питати сервер.
//
// 🔴 ДВА ПРАВИЛА, І ОБИДВА ПРО ЦІНУ ЗАПИТУ, А НЕ ПРО ВИГЛЯД.
//   · Не раніше ніж через `SUGGEST_DEBOUNCE_MS` після останньої літери:
//     «Antw» набирається чотирма натисками, а запит потрібен один.
//   · Не менше `MIN_LETTERS` літер: API відповідає 400 на коротший рядок
//     (`MIN_QUERY` у places-suggest.ts), тож два знаки були б запитом, який
//     відомо відхилять. Число одне на планувальник і на це поле.
// 🔴 Запит, який ще летить, коли людина дописала літеру, ПЕРЕРИВАЄТЬСЯ
// сигналом, а відповідь на нього відкидається — за сигналом, а не за
// прапорцем у стані (так само, як `place-field.tsx`).

export const SUGGEST_DEBOUNCE_MS = 300;
export const SUGGEST_MIN_LETTERS = MIN_LETTERS;

export type SuggestFetcher = (q: string, signal: AbortSignal) => Promise<SuggestOutcome>;

export function createSuggester(
  fetcher: SuggestFetcher,
  /** `null` — запит закороткий: список скинути. */
  onResult: (q: string, outcome: SuggestOutcome | null) => void,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ctl: AbortController | null = null;

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    ctl?.abort();
    ctl = null;
  };

  return {
    type(text: string) {
      cancel();
      const q = text.trim();
      if ([...q].length < SUGGEST_MIN_LETTERS) {
        onResult(q, null);
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        const mine = new AbortController();
        ctl = mine;
        void fetcher(q, mine.signal).then((outcome) => {
          if (mine.signal.aborted) return;
          onResult(q, outcome);
        });
      }, SUGGEST_DEBOUNCE_MS);
    },
    dispose: cancel,
  };
}
