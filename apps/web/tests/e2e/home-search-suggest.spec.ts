import { expect, test } from './api-request';

// CAMP-441/15 — поле пошуку головної питає /places/suggest: не раніше
// debounce, не раніше трьох літер, з комбобоксом. Мережу мокаємо маршрутом
// (хост API у збірці CI порожній), рахуємо ЗАПИТИ, а не стан.
//
// 🔴 Відповідь API містить і село, яке НЕ є найближчим містечком жодного
// кемпінгу (`/search?q=<село>` дав би порожню сторінку): у списку мають
// лишитись лише кемпінги, бо `/search` знаходить тільки їх (рецензія #674).

const SUGGEST = '**/places/suggest';
const ITEMS = {
  items: [
    { kind: 'village', name: 'Alcorcon Nobody', country: 'es', lat: 40.35, lon: -3.82 },
    { kind: 'campsite', name: 'Camping Antwerpen', country: 'be', lat: 51.22, lon: 4.4, slug: 'camping-antwerpen' },
    { kind: 'campsite', name: 'Camping Antibes', country: 'fr', lat: 43.58, lon: 7.12, slug: 'camping-antibes' },
  ],
};

async function typeAfterHydration(page: import('@playwright/test').Page, text: string) {
  const input = page.getByTestId('home-search-input');
  await expect(async () => {
    await input.fill('');
    await input.pressSequentially(text, { delay: 30 });
    await expect(page.getByTestId('home-search-option').first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return input;
}

test.describe('🔴 CAMP-441/15 — підказки в пошуку головної', () => {
  test('дві літери — жодного запиту; три — рівно один, список із ARIA; Escape закриває', async ({ page }) => {
    const bodies: string[] = [];
    await page.route(SUGGEST, async (route) => {
      bodies.push(route.request().postData() ?? '');
      await route.fulfill({ json: ITEMS });
    });
    await page.goto('/');
    const input = page.getByTestId('home-search-input');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input, 'живий регіон не має бути описом поля').not.toHaveAttribute('aria-describedby', /.+/);

    await expect(async () => {
      await input.fill('');
      await input.pressSequentially('an', { delay: 40 });
      await page.waitForTimeout(700);
      expect(bodies, 'запит пішов на дві літери').toEqual([]);
    }).toPass({ timeout: 15_000 });

    await input.pressSequentially('t', { delay: 40 });
    const list = page.getByTestId('home-search-suggestions');
    await expect(list).toBeVisible();
    expect(bodies).toEqual([JSON.stringify({ q: 'ant' })]);
    await expect(input).toHaveAttribute('aria-expanded', 'true');

    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
    await input.press('Escape');
    await expect(list).toBeHidden();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
    await expect(input, 'перший Escape із відкритим списком не має стирати текст').toHaveValue('ant');
  });

  test('🔴 село без кемпінгу в підказки не потрапляє: лише кемпінги, які /search знаходить', async ({ page }) => {
    await page.route(SUGGEST, (route) => route.fulfill({ json: ITEMS }));
    await page.goto('/');
    await typeAfterHydration(page, 'alc');
    const names = await page.getByTestId('home-search-option').locator('.ct-find__option-name').allTextContents();
    expect(names).toEqual(['Camping Antwerpen', 'Camping Antibes']);
  });

  test('вибір підказки відправляє форму на /search?q=<назва кемпінгу>', async ({ page }) => {
    await page.route(SUGGEST, (route) => route.fulfill({ json: ITEMS }));
    await page.goto('/');
    const input = await typeAfterHydration(page, 'antw');
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(page).toHaveURL((u) => u.pathname === '/search' && u.searchParams.get('q') === 'Camping Antwerpen');
  });

  test('🔴 ArrowDown, дописати літеру, Enter — відправляється набране, а не стара підказка', async ({ page }) => {
    await page.route(SUGGEST, (route) => route.fulfill({ json: ITEMS }));
    await page.goto('/');
    const input = await typeAfterHydration(page, 'antw');
    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
    // Без очікування між літерою й Enter: відповідь на новий запит ще не
    // прийшла (debounce), тож скинути підсвітку може лише сам ввід.
    await input.press('x');
    await input.press('Enter');
    await expect(page).toHaveURL((u) => u.pathname === '/search' && u.searchParams.get('q') === 'antwx');
  });

  test('Escape без відкритого списку не проковтується: поле очищується як зазвичай', async ({ page }) => {
    await page.goto('/');
    const input = page.getByTestId('home-search-input');
    await expect(async () => {
      await input.fill('ab');
      await input.press('Escape');
      await expect(input).toHaveValue('', { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  });
});
