import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CAMP-441 (review items 8, 25, 29): the planner, the two calculators and
 * the search page had no banner, so their page rows are seeded here — title,
 * search-engine description and the word on the banner ticker.
 *
 * Additive only: a slug that already has a row is left alone, so a text the
 * owner has edited is never overwritten. `down` removes only these four.
 *
 * `/plan` and `/search` stay `noindex` (their `robots` in code says so); the
 * two calculators are indexable, as they were.
 */
const PAGES = [
  {
    slug: 'plan',
    title: 'Trip planner',
    metaDescription:
      'Plan a trip between places in the EU, day by day: a campsite for each night and the reason it was chosen. Distances are straight lines, not roads.',
    ticker: 'PLANNER',
    noindex: true,
  },
  {
    slug: 'search',
    title: 'Search',
    metaDescription:
      'Find a campsite by name, by region, or by somewhere near it.',
    ticker: 'SEARCH',
    noindex: true,
  },
  {
    slug: 'camper-trip-cost',
    title: 'What does a camper trip cost?',
    metaDescription:
      'Work out the cost of a camper trip with this week’s real fuel prices for all 27 EU countries, published by the European Commission.',
    ticker: 'TRIP COST',
    noindex: false,
  },
  {
    slug: 'camper-packing-list',
    title: 'Camper packing list',
    metaDescription:
      'A packing list for a camper trip, built from how you travel: vehicle, season, nights, people. Shareable as a link, and honest about what it leaves out.',
    ticker: 'PACKING',
    noindex: false,
  },
] as const;

export class SeedUtilityPagesBanners1798060000000 implements MigrationInterface {
  name = 'SeedUtilityPagesBanners1798060000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const p of PAGES) {
      const existing: Array<{ count: string }> = await queryRunner.query(
        `SELECT count(*)::text AS count FROM pages WHERE slug = $1 AND type = 'page'`,
        [p.slug],
      );
      if (Number(existing[0]?.count ?? 0) > 0) continue;

      const row: Array<{ id: string }> = await queryRunner.query(
        `INSERT INTO pages (slug, type, status, published_at, sort, noindex)
         VALUES ($1, 'page', 'published', now(), 1, $2)
         RETURNING id`,
        [p.slug, p.noindex],
      );
      await queryRunner.query(
        `INSERT INTO page_translations
           (page_id, language_code, title, meta_title, meta_description, banner_ticker)
         VALUES ($1, 'en', $2, NULL, $3, $4)`,
        [row[0].id, p.title, p.metaDescription, p.ticker],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const slugs = PAGES.map((p) => p.slug);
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
