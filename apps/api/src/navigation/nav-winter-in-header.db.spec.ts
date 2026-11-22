import { DataSource, type QueryRunner } from 'typeorm';
import { NavWinterInHeader1798070000000 } from '../migrations/1798070000000-NavWinterInHeader';

/**
 * CAMP-441/2: /camping/winter in the HEADER. Real table, transaction rolled
 * back: the row lands under header /camping with an English label, a second
 * up() adds nothing, up() changes no existing row, down() removes only its
 * own row and leaves the footer's winter item (CAMP-525) alone.
 */
describe('NavWinterInHeader', () => {
  let ds: DataSource;
  let qr: QueryRunner;
  const m = new NavWinterInHeader1798070000000();

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url:
        process.env.CAMP_TEST_DATABASE_URL ??
        process.env.CI_DATABASE_URL ??
        'postgres://localhost:5432/camptribe_dev',
    });
    await ds.initialize();
  });
  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
  });
  beforeEach(async () => {
    qr = ds.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
  });
  afterEach(async () => {
    await qr.rollbackTransaction();
    await qr.release();
  });

  const inHeader = async (): Promise<
    Array<{ label: string; visible: boolean; location: string }>
  > =>
    qr.query(
      `SELECT t.label, n.visible, n.location FROM navigation n
         JOIN navigation p ON p.id = n.parent_id
         LEFT JOIN navigation_translations t ON t.navigation_id = n.id AND t.language_code = 'en'
        WHERE n.location = 'header' AND n.href = '/camping/winter'
          AND p.location = 'header' AND p.href = '/camping' AND p.parent_id IS NULL`,
    );
  const snapshot = async (): Promise<unknown[]> =>
    qr.query(
      `SELECT id, location, sort, href, parent_id, visible FROM navigation
        WHERE NOT (location = 'header' AND href = '/camping/winter') ORDER BY id`,
    );

  it('🔴 after up(): header /camping has the winter child labelled "Winter camping"', async () => {
    await m.down(qr);
    expect(await inHeader()).toEqual([]);
    await m.up(qr);
    expect(await inHeader()).toEqual([
      { label: 'Winter camping', visible: true, location: 'header' },
    ]);
  });

  it('🔴 a second up() adds nothing', async () => {
    await m.down(qr);
    await m.up(qr);
    await m.up(qr);
    expect((await inHeader()).length).toBe(1);
  });

  it('🔴 up() is additive: every other navigation row is unchanged', async () => {
    await m.down(qr);
    const before = await snapshot();
    await m.up(qr);
    expect(await snapshot()).toEqual(before);
  });

  it('🔴 down() removes only the header row; a footer winter item stays', async () => {
    // Control row made here (rolled back): the dev DB may not carry CAMP-525.
    const [fp] = (await qr.query(
      `INSERT INTO navigation (location, sort, href, parent_id, visible)
       VALUES ('footer', 900, '/camping', NULL, true) RETURNING id`,
    )) as Array<{ id: string }>;
    const [fc] = (await qr.query(
      `INSERT INTO navigation (location, sort, href, parent_id, visible)
       VALUES ('footer', 0, '/camping/winter', $1, true) RETURNING id`,
      [fp.id],
    )) as Array<{ id: string }>;
    const footer = (): Promise<Array<{ id: string }>> =>
      qr.query(
        `SELECT id FROM navigation WHERE location = 'footer' AND href = '/camping/winter'`,
      );
    expect(await footer()).toEqual([{ id: fc.id }]);
    await m.up(qr);
    expect((await inHeader()).length).toBe(1);
    await m.down(qr);
    expect(await inHeader()).toEqual([]);
    expect(await footer()).toEqual([{ id: fc.id }]);
  });

  it('🔴 down() leaves an owner-made header row alone (up() found it, did not insert it)', async () => {
    const [p] = (await qr.query(
      `SELECT id FROM navigation WHERE location = 'header' AND href = '/camping' AND parent_id IS NULL`,
    )) as Array<{ id: string }>;
    await m.down(qr);
    await qr.query(
      `INSERT INTO navigation (location, sort, href, parent_id, visible)
       VALUES ('header', 0, '/camping/winter', $1, true)`,
      [p.id],
    );
    await m.up(qr);
    await m.down(qr);
    // down() must not have deleted the owner's row.
    expect((await inHeader()).length).toBe(1);
  });
});
