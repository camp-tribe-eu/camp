import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * CAMP-534: згода прокатної компанії на показ.
 *
 * Поки сайт закритий, показуємо всі 36 компаній. Перед відкриттям власник
 * пише кожній, і в ПУБЛІЧНОМУ режимі лишаються лише ті, хто дав згоду.
 * Ці дві колонки — де власник цю згоду записує (у Directus).
 *
 * 🔴 ЛИШЕ ДОДАЄМО, нічого не видаляємо й не перейменовуємо. `NULL` у
 * `consent_at` означає «згоди немає» — і це стан усіх наявних рядків, тож
 * після викладки публічна збірка не покаже нікого, доки власник не заповнить
 * дати. Це навмисно: мовчання не є згодою.
 *
 *   consent_at   — дата, коли компанія дала згоду
 *   consent_ref  — де це лежить: номер листа чи посилання
 */
export class RentalProviderConsent1798060000000 implements MigrationInterface {
  name = 'RentalProviderConsent1798060000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE rental_providers
        ADD COLUMN IF NOT EXISTS consent_at date NULL,
        ADD COLUMN IF NOT EXISTS consent_ref text NULL
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE rental_providers
        DROP COLUMN IF EXISTS consent_ref,
        DROP COLUMN IF EXISTS consent_at
    `);
  }
}
