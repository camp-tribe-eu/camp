import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CAMP-441/2: `/camping/winter` у ШАПЦІ. Власник: «кожна сторінка досяжна з
 * меню». CAMP-525 поставила зиму лише в колонку підвалу; шапка, яку бачить
 * кожен, її не мала.
 *
 * Дитина кореневого `/camping` у шапці: панель «Campsites» малює дітей без
 * групи першою колонкою, а країни — наступною (`lib/nav-groups.ts`).
 *
 * ТІЛЬКИ ДОДАЄ: жоден наявний рядок не змінюється й не видаляється.
 * Ідемпотентно (повтор не дає дубля).
 *
 * 🔴 `down()` ПРИБИРАЄ ЛИШЕ РЯДОК, ЯКИЙ ВСТАВИЛА `up()`. Колонки-мітки в
 * таблиці немає, тож мітка — `sort = 1798070`: число власне цієї міграції,
 * яке власник у CMS не поставить. Якщо `up()` знайшла вже наявний пункт
 * (його завів власник), цей рядок має інший `sort`, і `down()` його не
 * зачепить.
 */
export const WINTER_HEADER_SORT = 1798070;

export class NavWinterInHeader1798070000000 implements MigrationInterface {
  name = 'NavWinterInHeader1798070000000';

  private readonly href = '/camping/winter';

  public async up(q: QueryRunner): Promise<void> {
    const parent = (await q.query(
      `SELECT id FROM navigation
        WHERE location = 'header' AND href = '/camping' AND parent_id IS NULL
        LIMIT 1`,
    )) as Array<{ id: string }>;
    if (parent.length === 0) {
      throw new Error(
        'CAMP-441/2: у шапці немає кореневого /camping, під який мав стати ' +
          '/camping/winter. Перевір SeedNavigation1792300000000.',
      );
    }
    const seen = (await q.query(
      `SELECT id FROM navigation
        WHERE location = 'header' AND href = $1 AND parent_id = $2`,
      [this.href, parent[0].id],
    )) as Array<{ id: string }>;
    if (seen.length > 0) return;

    const row = (await q.query(
      `INSERT INTO navigation (location, sort, href, parent_id, visible)
       VALUES ('header', $1, $2, $3, true) RETURNING id`,
      [WINTER_HEADER_SORT, this.href, parent[0].id],
    )) as Array<{ id: string }>;
    await q.query(
      `INSERT INTO navigation_translations (navigation_id, language_code, label)
       VALUES ($1, 'en', 'Winter camping')`,
      [row[0].id],
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DELETE FROM navigation_translations WHERE navigation_id IN (
         SELECT c.id FROM navigation c
           JOIN navigation p ON p.id = c.parent_id
          WHERE c.location = 'header' AND c.href = $1 AND c.sort = $2
            AND p.location = 'header' AND p.href = '/camping' AND p.parent_id IS NULL)`,
      [this.href, WINTER_HEADER_SORT],
    );
    await q.query(
      `DELETE FROM navigation c USING navigation p
        WHERE p.id = c.parent_id
          AND c.location = 'header' AND c.href = $1 AND c.sort = $2
          AND p.location = 'header' AND p.href = '/camping' AND p.parent_id IS NULL`,
      [this.href, WINTER_HEADER_SORT],
    );
  }
}
