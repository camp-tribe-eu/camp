'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { countryName } from '@/lib/api';
import { suggestPlaces } from '@/lib/place-source';
import type { ChosenPlace } from '@/lib/plan';
import { createSuggester, searchablePlaces } from '@/lib/suggest-scheduler';

// CAMP-441/15 — поле пошуку головної з підказками: «Ant» → Antwerpen,
// Antibes, … Поле лишається звичайним `type=search` у формі `GET /search`:
// без скрипта й до гідратації воно працює як було. Підказки — надбудова.
//
// 🔴 ARIA-КОМБОБОКС ПО APG (так само, як `place-field.tsx`): `role=combobox`,
// `aria-controls`, `aria-activedescendant`, стрілки / Enter / Escape; кількість
// знайденого оголошує `aria-live`. Вибір підказки ПІДСТАВЛЯЄ її назву в поле
// й відправляє форму: `/search` шукає за назвою, окремого посилання на
// кемпінг із підказки немає (API її віддає, а `readPlace` відкидає).
// 🔴 Порожнє не малюємо: немає підказок (закоротко, нічого немає, API
// недоступний) — списку немає зовсім, а не порожня рамка.

export function HomeSearchInput({
  name,
  placeholder,
  labelledBy,
  testId,
}: {
  name: string;
  placeholder?: string;
  labelledBy: string;
  testId: string;
}) {
  const [places, setPlaces] = useState<ChosenPlace[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const suggester = useMemo(
    () =>
      createSuggester(
        (q, signal) => suggestPlaces(q, signal),
        (_q, outcome) => {
          setPlaces(outcome?.status === 'found' ? searchablePlaces(outcome.places) : []);
          setActive(-1);
        },
      ),
    [],
  );
  useEffect(() => suggester.dispose, [suggester]);

  const showList = open && places.length > 0;

  const choose = (p: ChosenPlace) => {
    const input = inputRef.current;
    if (!input) return;
    input.value = p.name;
    suggester.dispose();
    setOpen(false);
    setPlaces([]);
    setActive(-1);
    input.form?.requestSubmit();
  };

  return (
    <div className="ct-find__combo">
      <input
        ref={inputRef}
        className="ct-find__input"
        type="search"
        name={name}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        aria-labelledby={labelledBy}
        autoComplete="off"
        enterKeyHint="search"
        placeholder={placeholder}
        data-testid={testId}
        onChange={(e) => {
          // Підсвічений рядок належить СТАРОМУ списку: Enter після дописаної
          // літери має відправити набране, а не підказку, якої вже немає.
          setActive(-1);
          setOpen(true);
          suggester.type(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && places.length > 0) {
            e.preventDefault();
            setOpen(true);
            setActive((a) => (a + 1) % places.length);
          } else if (e.key === 'ArrowUp' && places.length > 0) {
            e.preventDefault();
            setOpen(true);
            setActive((a) => (a <= 0 ? places.length - 1 : a - 1));
          } else if (e.key === 'Enter' && showList && active >= 0) {
            e.preventDefault();
            choose(places[active]);
          } else if (e.key === 'Escape' && showList) {
            // Лише коли список видно: інакше Escape — звичайна дія поля (очистити).
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      {showList && (
        <ul id={listId} role="listbox" aria-label="Suggestions" data-testid="home-search-suggestions" className="ct-find__list">
          {places.map((p, i) => (
            <li
              key={`${p.kind}-${p.label}-${p.lat}-${p.lon}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              data-testid="home-search-option"
              // `onMouseDown`: клік спершу забрав би фокус, blur закрив би список.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
              className="ct-find__option"
            >
              <span className="ct-find__option-name">{p.name}</span>
              <span className="ct-find__option-kind">
                {p.kind}, {countryName(p.country)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p aria-live="polite" className="sr-only">
        {showList ? `${places.length} ${places.length === 1 ? 'suggestion' : 'suggestions'}. Use the arrow keys to choose one.` : ''}
      </p>
    </div>
  );
}
