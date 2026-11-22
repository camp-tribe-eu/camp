import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { SiteHeader } from "@/components/site-chrome";
import type { NavItem } from "@/lib/navigation";
import { renderComponent } from "./render-component";

// CAMP-441/9 — кнопки шапки (пошук, кабінет, тема) — скло, як і смуга.
// Клас читається з ВИДАНОГО HTML, а правило — з globals.css, бо тест у
// Node не рахує стилі; обидва кінці перевіряються окремо.
const NAV: NavItem[] = [
  { href: "/map", label: "Map", children: [] },
  { href: "/search", label: "Search", children: [] },
];
const html = renderComponent(SiteHeader, { nav: NAV });
const css = readFileSync(join(__dirname, "..", "..", "src", "app", "globals.css"), "utf8");

function classOf(testId: string): string {
  const tag = new RegExp(`<[a-z]+\\b[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0] ?? "";
  expect(tag, `${testId} немає в HTML шапки`).not.toBe("");
  return /class="([^"]*)"/.exec(tag)?.[1] ?? "";
}

test("🔴 пошук, кабінет і тема несуть клас скла", () => {
  for (const id of ["header-search", "header-account", "theme-toggle"]) {
    expect(classOf(id).split(/\s+/), id).toContain("ct-glass-btn");
  }
});

test("🔴 .ct-glass-btn: blur, прозоре тло з тієї ж змінної, що й смуга, і суцільний запас без backdrop-filter", () => {
  const rule = /\.ct-glass-btn\s*{([^}]*)}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/backdrop-filter:\s*blur\(8px\)/);
  expect(rule).toContain("var(--glass-tint)");
  const fallback = /@supports not \(\s*\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\s*\) {\s*\.ct-glass-btn\s*{([^}]*)}/.exec(css)?.[1] ?? "";
  expect(fallback, "немає суцільного запасу для браузерів без backdrop-filter").toContain("background-color: var(--surface)");
});

test("в острові (темна смуга) скло кнопки біле, а не світла поверхня: білий значок лишається читаним", () => {
  const rule = /header\[data-stacked="true"\] \.ct-glass-btn\s*{([^}]*)}/.exec(css)?.[1] ?? "";
  expect(rule).toMatch(/background-color:\s*rgb\(255 255 255/);
});
