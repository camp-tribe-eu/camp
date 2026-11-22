import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { AppDataSource } from '../data-source';
import { RentalProvidersService } from './rental-providers.service';

// CAMP-534: сервіс віддає `consentAt` зі справжньої колонки, створеної
// справжньою міграцією. Файл створює власну базу `camp534_*`, прибирає її
// і НЕ скіпається без бази — падає, як сусідні `*.db.spec.ts`.

const ADMIN_URL =
  process.env.CAMP_TEST_DATABASE_URL ?? process.env.CI_DATABASE_URL;

jest.setTimeout(180_000);

let admin: Client;
let db: DataSource;
let dbName: string;
let service: RentalProvidersService;

beforeAll(async () => {
  if (!ADMIN_URL) {
    throw new Error(
      'Set CAMP_TEST_DATABASE_URL (any PostGIS database you may CREATE DATABASE in). This suite FAILS instead of skipping.',
    );
  }
  admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  dbName = `camp534_${process.pid}_${Date.now()}`;
  await admin.query(`CREATE DATABASE ${dbName}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;
  db = new DataSource({
    ...AppDataSource.options,
    url: url.toString(),
  } as never);
  await db.initialize();
  await db.query('CREATE EXTENSION IF NOT EXISTS postgis');
  await db.runMigrations();

  for (const [slug, consent] of [
    ['with-consent', "DATE '2026-11-20'"],
    ['no-consent', 'NULL'],
  ] as const) {
    await db.query(
      `INSERT INTO rental_providers
         (slug, name, home_country, website, source_url, status, consent_at, consent_ref)
       VALUES ($1, $1, 'BE', 'https://example.invalid', 'https://example.invalid/a',
               'published'::rental_providers_status_enum, ${consent}, 'letter-1')`,
      [slug],
    );
  }
  service = new RentalProvidersService(db);
});

afterAll(async () => {
  await db?.destroy();
  await admin?.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin?.end();
});

describe('consentAt з бази', () => {
  it('list: дата як YYYY-MM-DD або null; обидві компанії на місці', async () => {
    const r = await service.list({});
    expect(r.map((p) => [p.slug, p.consentAt])).toEqual([
      ['no-consent', null],
      ['with-consent', '2026-11-20'],
    ]);
  });

  it('bySlug: те саме, і consent_ref назовні не йде', async () => {
    const yes = await service.bySlug('with-consent');
    expect(yes.consentAt).toBe('2026-11-20');
    expect((await service.bySlug('no-consent')).consentAt).toBeNull();
    expect(JSON.stringify(yes)).not.toContain('letter-1');
  });
});
