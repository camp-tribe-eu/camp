import { expect, test } from "@playwright/test";
import { SearchWidget } from "@/components/search-widget";
import { renderComponent } from "./render-component";

// CAMP-441/15 — поле пошуку головної як комбобокс. Читає ВИДАНИЙ HTML.
const html = renderComponent(SearchWidget, {
  search: { label: "Search campsites", placeholder: "Name or place", button: "Search", action: "/search" },
});
const input = /<input\b[^>]*data-testid="home-search-input"[^>]*>/.exec(html)?.[0] ?? "";

test("🔴 поле — комбобокс зі списком підказок, закритий за замовчуванням", () => {
  expect(input, "поле пошуку не знайдено в HTML").not.toBe("");
  expect(input).toContain('role="combobox"');
  expect(input).toContain('aria-autocomplete="list"');
  expect(input).toContain('aria-expanded="false"');
  expect(input).toMatch(/aria-controls="[^"]+"/);
  expect(input).toContain('name="q"');
});

test("🔴 порожнього списку не малюємо: без набраного тексту listbox немає в HTML", () => {
  expect(html).not.toContain('role="listbox"');
  expect(html).not.toContain('role="option"');
});

test("форма лишається звичайним GET на /search (працює без скрипта)", () => {
  expect(html).toContain('action="/search"');
  expect(html).toContain('method="get"');
});
