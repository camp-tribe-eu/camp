import { expect, test } from './api-request';

// CAMP-441/15 — поле пошуку головної питає /places/suggest: не раніше
// debounce, не раніше трьох літер, з комбобоксом. Мережу мокаємо маршрутом
// (хост API у збірці CI порожній), рахуємо ЗАПИТИ, а не стан.

const SUGGEST = '**/places/suggest';
const ITEMS = {
  items: [
    { kind: 'city', name: 'Antwerpen', country: 'be', lat: 51.22, lon: 4.4 },
    { kind: 'town', name: 'Antibes', country: 'fr', lat: 43.58, lon: 7.12 },
  ],
};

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

    // Друк після гідрації: повторюємо, доки перші літери не «з'їла» сторінка.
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
    await expect(page.getByTestId('home-search-option')).toHaveCount(2);

    await input.press('ArrowDown');
    await expect(input).toHaveAttribute('aria-activedescendant', /.+/);
    await input.press('Escape');
    await expect(list).toBeHidden();
    await expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  test('вибір підказки відправляє форму на /search?q=<назва>', async ({ page }) => {
    await page.route(SUGGEST, (route) => route.fulfill({ json: ITEMS }));
    await page.goto('/');
    const input = page.getByTestId('home-search-input');
    await expect(async () => {
      await input.fill('');
      await input.pressSequentially('antw', { delay: 30 });
      await expect(page.getByTestId('home-search-option').first()).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15_000 });
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(page).toHaveURL((u) => u.pathname === '/search' && u.searchParams.get('q') === 'Antwerpen');
  });
});
