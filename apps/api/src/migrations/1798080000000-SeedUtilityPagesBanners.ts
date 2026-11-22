import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CAMP-441 (review items 8, 25, 29): the planner, the two calculators and
 * the search page had no banner. This seeds the page row each one reads —
 * title and the word on the banner ticker, nothing else.
 *
 * 🔴 ONLY WHAT THE PAGES READ. Their meta title, description, robots and
 * breadcrumbs stay in code (`/plan` and `/search` are `noindex` there, with
 * tests), so no meta description and no `noindex` is seeded here: a second
 * copy nobody reads would drift from the one that counts.
 *
 * Additive: a slug that already has a row is left alone, so a text the
 * owner has edited is never overwritten. `down` removes only these four.
 */
const UTILITY_PAGES = [
  { slug: 'plan', title: 'Trip planner', ticker: 'PLANNER' },
  { slug: 'search', title: 'Search', ticker: 'SEARCH' },
  {
    slug: 'camper-trip-cost',
    title: 'What does a camper trip cost?',
    ticker: 'TRIP COST',
  },
  {
    slug: 'camper-packing-list',
    title: 'Camper packing list',
    ticker: 'PACKING',
  },
] as const;

export class SeedUtilityPagesBanners1798080000000 implements MigrationInterface {
  name = 'SeedUtilityPagesBanners1798080000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const p of UTILITY_PAGES) {
      const existing: Array<{ count: string }> = await queryRunner.query(
        `SELECT count(*)::text AS count FROM pages WHERE slug = $1 AND type = 'page'`,
        [p.slug],
      );
      if (Number(existing[0]?.count ?? 0) > 0) continue;

      const row: Array<{ id: string }> = await queryRunner.query(
        `INSERT INTO pages (slug, type, status, published_at, sort)
         VALUES ($1, 'page', 'published', now(), 1)
         RETURNING id`,
        [p.slug],
      );
      await queryRunner.query(
        `INSERT INTO page_translations
           (page_id, language_code, title, banner_ticker)
         VALUES ($1, 'en', $2, $3)`,
        [row[0].id, p.title, p.ticker],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const slugs = UTILITY_PAGES.map((p) => p.slug);
    await queryRunner.query(
      `DELETE FROM page_translations
        WHERE page_id IN (SELECT id FROM pages WHERE slug = ANY($1) AND type = 'page')`,
      [slugs],
    );
    await queryRunner.query(
      `DELETE FROM pages WHERE slug = ANY($1) AND type = 'page'`,
      [slugs],
    );
  }
}
