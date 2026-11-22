// CAMP-89: Directus roles, policies and collection visibility as code.
//
// Why a script and not clicking in the UI: staging and production must end
// up with the same permissions as local, and "someone configured it once"
// is not a thing you can review, diff or repeat. Run it as many times as
// you like - it is idempotent.
//
//   cd apps/cms && node configure.mjs
//
// Schema (tables, columns, constraints) is NOT touched here. That belongs
// to the TypeORM migrations in apps/api, which stay the single source of
// truth for DDL - see CAMP-89 and the Directus licence note in CAMP-62.

import 'dotenv/config';

const BASE = process.env.PUBLIC_URL ?? 'http://localhost:8055';

/**
 * Tables Directus auto-detects but nobody should edit through it.
 *
 * 🔴 `users` is the important one: it holds password hashes for site
 * visitors. Directus exposing it by default is exactly the kind of thing
 * that is nobody's fault until it is everybody's problem.
 */
const HIDDEN = {
  users: 'Site visitors — password hashes. Managed by the API, never here.',
  trips: 'Private user data. Managed by the API.',
};

/**
 * 🔴 ТАБЛИЦІ, ЯКІ МИ НАВМИСНО НЕ РЕЄСТРУЄМО ВЗАГАЛІ.
 *
 * Заміряно 20.10.2026 на живому Directus: приховування таблиці її
 * РЕЄСТРУЄ, тобто кожен рядок у `HIDDEN` коштує місця в ліміті. Із
 * вісьмома колекціями моделі контенту (CAMP-362) вийшло 28 при стелі
 * Core 25 — перебір на три.
 *
 * Ці три не дають нічого, що варте місця: редактор їх не бачить ні так,
 * ні так, а адмін і без реєстрації знайде їх у Data Model.
 *
 * 🔴 І ДОСТУП ВІД РЕЄСТРАЦІЇ НЕ ЗАЛЕЖИТЬ. Заміряно там само:
 * `directus_permissions` має 40 рядків на 15 колекцій, і для жодної з
 * цих таблиць немає ЖОДНОГО гранта — Directus відмовляє за
 * замовчуванням. Саме тому `osm_camping_staging` і віддавав 403, а не
 * через прапорець `hidden`. `verify-permissions.mjs` тепер перевіряє це
 * прогоном, разом із `auth_tokens` і `sessions`, які незареєстровані від
 * початку.
 *
 * 🔴 НА ВЖЕ НАЛАШТОВАНОМУ ІНСТАНСІ цього замало: там вони лишаються
 * зареєстрованими, бо скрипт просто їх не чіпає. Зняти реєстрацію можна
 * ЛИШЕ видаленням рядка в `directus_collections` напряму:
 *
 *   DELETE FROM directus_collections
 *    WHERE collection IN ('migrations','osm_camping_staging','trip_stops');
 *
 * Вендорським `DELETE /collections/:key` — НІ: він дропає таблицю разом
 * із даними. Див. попередження в кроці 1.
 */
const NOT_REGISTERED = {
  trip_stops: 'Private user data, and `trips` beside it is already hidden.',
  migrations: 'TypeORM bookkeeping. Nobody edits it, nobody reads it here.',
  osm_camping_staging: 'Raw OSM staging, rebuilt weekly by the pipeline.',
  spatial_ref_sys: 'PostGIS internals — Directus does not even detect it.',

  // 🔴 ЗАМІРЯНО 11.11.2026 НА ПРОДІ: у кожної з цих трьох РІВНО НУЛЬ
  // рядків, і жодна не має споживача на сайті. Три зареєстровані
  // колекції — це три місця зі стелі Core 25, витрачені на порожнечу.
  // Власник 11.11 сказав прямо: межу тримати, бо незареєстрована
  // таблиця в PostgreSQL коштує нуль. Коли фіча зʼявиться РАЗОМ із
  // даними, колекція повернеться сюди ж, одним рядком.
  featured_blocks: 'Нуль рядків і нуль споживачів (заміряно 11.11.2026).',
  rental_cities: 'Нуль рядків: сторінок міст оренди ще немає (CAMP-225).',
  rental_city_translations: 'Нуль рядків; перекладати нічого.',
};

/** Editorial collections, with the icon and note an editor actually sees. */
const CONTENT = {
  guides: { icon: 'article', note: 'Guides and articles (CAMP-84).' },
  guide_translations: { icon: 'translate', note: 'One row per language.' },
  legal_pages: { icon: 'gavel', note: 'Privacy, terms, disclaimer, affiliate, attribution.' },
  legal_page_translations: { icon: 'translate', note: 'Plain-language summary is required (GDPR art. 12).' },
  camper_types: { icon: 'rv_hookup', note: 'Static camper categories. No prices — we have none.' },
  camper_type_translations: { icon: 'translate', note: 'One row per language.' },
  languages: { icon: 'language', note: 'A row here is not a launched locale.' },

  // 🔴 CAMP-534: згода прокатних компаній на показ. Власник заповнює
  // `Consent At` і `Consent Ref` у картці компанії; у ПУБЛІЧНОМУ
  // режимі сайту без дати компанія не показується ніде. Це +1 до
  // зареєстрованих колекцій (до цього рядка — 24); решта полів компанії
  // тут також доступні редактору, бо Directus не звужує поля без ліцензії.
  rental_providers: {
    icon: 'local_shipping',
    note: 'Прокатні компанії. «Consent At» порожнє — у публічному режимі компанії не видно.',
  },

  // ── CAMP-362: сторінки зі СЕКЦІЙ ─────────────────────────────────
  //
  // 🔴 Вісім колекцій, і це найбільший приріст за раз. Чому не менше:
  // кожна таблиця перекладів МУСИТЬ бути зареєстрована окремо, бо
  // інтерфейс Translations у Directus будується на звʼязку з
  // колекцією, а не з таблицею. Поля такого обмеження не мають — саме
  // тому типи секцій живуть полем `type` в ОДНІЙ `page_sections`, а не
  // дванадцятьма колекціями, як радить туторіал вендора.
  pages: { icon: 'web', note: 'Сторінки й дописи. Тип розрізняє їх, верстка та сама.' },
  page_translations: { icon: 'translate', note: 'Заголовок і опис — по рядку на мову.' },
  page_sections: {
    icon: 'view_agenda',
    note: 'Універсальні секції. Нового типу НЕ треба міграції — лише значення в `type`.',
  },
  page_section_translations: {
    icon: 'translate',
    note: 'Увесь текст секції, разом із повторюваними блоками в `items`.',
  },
  navigation: { icon: 'menu', note: 'Меню: шапка, підвал, мобільне. Пункт не може бути власним батьком.' },
  navigation_translations: { icon: 'translate', note: 'Підпис пункту — по рядку на мову.' },
  site_settings: {
    icon: 'settings',
    // 🔴 РІВНО ОДИН РЯДОК, і це тримає база: `UNIQUE(singleton)` плюс
    // `CHECK(singleton)`. `singleton: true` тут лише щоб адмінка
    // показувала форму, а не список із одного елемента — обмеження
    // живе в схемі, не в цьому прапорці.
    singleton: true,
    note: 'Пошта, соцмережі, підпис у підвалі. Рядок рівно один — так тримає база.',
  },
  site_settings_translations: {
    icon: 'translate',
    note: 'Слоган і примітка в підвалі — по рядку на мову.',
  },
};

/** Read-only for editors: produced by the pipeline, not by hand. */
const READ_ONLY = {
  camping_spots: { icon: 'camping', note: 'From OpenStreetMap, rebuilt weekly. Edit at the source, not here.' },
  routes: { icon: 'route', note: 'Curated routes.' },
  route_points: { icon: 'pin_drop', note: 'Stops along a route.' },
};

/**
 * The moderation queues. `editable` is what the Moderator may change; the
 * rest of each row is what a visitor submitted and is read-only to them.
 */
const MODERATION = {
  photo_submissions: {
    icon: 'photo_camera',
    note: 'Shoot date is mandatory and public. Rejections need a reason.',
    editable: ['status', 'rejection_reason', 'reviewed_at', 'reviewed_by_directus_id'],
  },
  reviews: {
    icon: 'reviews',
    note: 'Rejections need a reason the author can act on.',
    editable: ['status', 'rejection_reason', 'reviewed_at', 'reviewed_by_directus_id'],
  },
  // «Report a problem»: a reader says the data is wrong, a person looks.
  // Nothing is applied to the campsite from here — the row is the inbox,
  // the decision is the moderator's, and the fix (if any) is a separate act.
  // 🔴 `contact` may name a person: readable by the Moderator, never edited,
  // never shown anywhere else. Retention is not decided (GDPR-REGISTER §10).
  problem_reports: {
    icon: 'flag',
    note: 'Readers report wrong data on a campsite page. Set status and a note; nothing changes on the site by itself. Contact is optional and only for a follow-up question.',
    editable: ['status', 'resolution_note', 'reviewed_at', 'reviewed_by_directus_id'],
  },
};

let token;

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = json?.errors?.[0]?.message ?? text;
    throw new Error(`${method} ${path} → ${res.status}: ${msg}`);
  }
  return json?.data;
}

async function login() {
  const res = await fetch(BASE + '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    }),
  });
  const json = await res.json();
  if (!json.data?.access_token) {
    throw new Error('Admin login failed — check ADMIN_EMAIL / ADMIN_PASSWORD in apps/cms/.env');
  }
  token = json.data.access_token;
}

/**
 * 🔴 СПЕРШУ ПЕРЕКОНАТИСЬ, ЩО ЗА ІМЕНЕМ СТОЇТЬ ТАБЛИЦЯ.
 *
 * Заміряно 20.10.2026. Попередня редакція покладалась на 404 — і
 * коментар казав «таблиці ще немає, це не помилка, пропускаємо». Вендор
 * так не поводиться: `PATCH /collections/<ім'я>` для НЕІСНУЮЧОЇ таблиці
 * 404 не віддає, а створює колекцію-порожнявку (meta без schema).
 *
 * Як це виявилось: на свіжій базі в списку зареєстрованих опинився
 * `osm_camping_staging`, хоча таблиці там немає — її створює конвеєр
 * OSM, а не міграції. Тобто скрипт сам її й вигадав.
 *
 * 🔴 Ціна не в ліміті — там я помилявся, і рецензія PR #296 це
 * заміряла: вендор порожнявок не рахує (`isFolder = schema === null`).
 * Ціна в іншому: в адмінці зʼявляється ім'я без таблиці, за яким нічого
 * немає, а наш власний лічильник через нього розходився з вендорським.
 *
 * Тому: читаємо колекцію ДО запису й пропускаємо, коли `schema` порожня.
 */
async function setCollectionMeta(name, meta) {
  let existing;
  try {
    existing = await api('GET', `/collections/${name}`);
  } catch (err) {
    if (String(err).includes('404')) {
      console.log(`   ⏭  ${name} — no such table, skipped`);
      return false;
    }
    throw err;
  }

  // 🔴 `schema: null` означає «Directus знає ім'я, але таблиці за ним
  // немає». Реєструвати таке — означає створити порожнявку, яка коштує
  // місця в ліміті й не дає нічого.
  if (!existing?.schema) {
    console.log(`   ⏭  ${name} — meta without a table, skipped`);
    return false;
  }

  await api('PATCH', `/collections/${name}`, { meta });
  return true;
}

/** Finds an existing row by a field, so re-runs update instead of duplicating. */
async function findOne(collection, field, value) {
  const rows = await api(
    'GET',
    `/${collection}?filter[${field}][_eq]=${encodeURIComponent(value)}&limit=1`,
  );
  return rows?.[0] ?? null;
}

async function upsertPolicy(name, description) {
  const existing = await findOne('policies', 'name', name);
  if (existing) return existing.id;
  const created = await api('POST', '/policies', {
    name,
    description,
    icon: 'badge',
    app_access: true,
    admin_access: false,
    enforce_tfa: false,
  });
  return created.id;
}

async function upsertRole(name, description) {
  const existing = await findOne('roles', 'name', name);
  if (existing) return existing.id;
  const created = await api('POST', '/roles', { name, description, icon: 'group' });
  return created.id;
}

async function linkPolicy(roleId, policyId) {
  const rows = await api(
    'GET',
    `/access?filter[role][_eq]=${roleId}&filter[policy][_eq]=${policyId}&limit=1`,
  );
  if (rows?.length) return;
  await api('POST', '/access', { role: roleId, policy: policyId });
}

/**
 * Replaces this policy's permissions wholesale.
 *
 * Wholesale on purpose: adding without removing is how a policy silently
 * accumulates access nobody meant to grant.
 */
async function setPermissions(policyId, grants) {
  const existing = await api('GET', `/permissions?filter[policy][_eq]=${policyId}&limit=-1`);
  for (const p of existing ?? []) {
    await api('DELETE', `/permissions/${p.id}`);
  }
  const refused = [];
  for (const g of grants) {
    const body = {
      policy: policyId,
      collection: g.collection,
      action: g.action,
      fields: g.fields ?? ['*'],
      permissions: g.permissions ?? {},
      validation: g.validation ?? {},
    };
    try {
      await api('POST', '/permissions', body);
    } catch (err) {
      // 🔴 Narrowing a permission to named fields is a licensed feature.
      // On the free Core tier the server answers
      //   "custom_permission_rules_enabled is a restricted resource".
      //
      // 🔴 THIS USED TO WIDEN THE GRANT TO `fields: ['*']` AND COUNT IT.
      // Review (CAMP-361) named the consequence: a Moderator meant to edit
      // `status` and `rejection_reason` would get every field of `reviews`
      // and `photo_submissions` instead — including whatever a later
      // migration adds. The comment said "locally that is acceptable", and
      // the README says we run locally WITHOUT a key, so the widened state
      // was the normal one, not the exception.
      //
      // A fallback must fail toward the state somebody NOTICES. A missing
      // permission is loud: the moderator opens the screen and cannot
      // save. A widened one is silent and stays silent until it is abused.
      // So: create nothing, count it, and make the run fail.
      const restricted =
        String(err).includes('custom_permission_rules_enabled') ||
        String(err).includes('restricted resource');
      if (!restricted || !g.fields) throw err;
      refused.push(`${g.collection}.${g.action} (${g.fields.join(', ')})`);
    }
  }
  return refused;
}

/**
 * 🔴 УМОВНІ ПОЛЯ — ТЕ, ЗАРАДИ ЧОГО ОДНА КОЛЕКЦІЯ ЗАМІСТЬ ДВАНАДЦЯТИ.
 *
 * Пункт 3 «Способу перевірки» CAMP-362: обрав `type=faq` — поля hero
 * сховані. Без цього «універсальні секції» означали б форму, де
 * редактор бачить усі поля всіх типів одразу й сам здогадується, які
 * з них стосуються обраного. Тобто ми заощадили б колекції ціною того,
 * що адмінка стала б гіршою за патерн вендора — а сенс був зворотний.
 *
 * Формат умови в Directus: масив `{ rule, hidden }`, де `rule` це
 * звичайний фільтр по полях ТОГО Ж рядка.
 *
 * 🔴 Ховаємо, а не робимо обовʼязковими: приховане поле зберігає
 * значення, якщо воно там уже є. Редактор, що помилився типом і
 * повернув його назад, нічого не втрачає.
 */
const SECTION_FIELD_CONDITIONS = {
  image_url: {
    hiddenFor: ['faq', 'cards'],
    note: 'Картинка — у hero та медіа-секціях; у FAQ і картках її немає.',
  },
  cta_href: {
    hiddenFor: ['faq'],
    note: 'Кнопка з посиланням; у FAQ її немає.',
  },
};

/**
 * 🔴 УМОВ НА `page_section_translations` НЕМАЄ, І ЦЕ НЕ НЕДОРОБКА.
 *
 * Перша редакція ставила ті самі умови ще й на переклади — і вони не
 * могли спрацювати НІКОЛИ. Правило написане двадцятьма рядками вище:
 * `rule` це фільтр по полях ТОГО Ж рядка. А в рядку перекладу колонки
 * `type` немає зовсім — `1792200000000-ContentModel.ts` дає йому
 * id, section_id, language_code, heading, subheading, body, image_alt,
 * cta_label, items. Тип живе в БАТЬКІВСЬКОМУ рядку.
 *
 * Заміряно вендорським валідатором, яким адмінка й вирішує, ховати
 * поле (`@directus/utils`, `validatePayload(parseFilter(rule), values,
 * { requireAll: true }).length === 0`):
 *   page_sections, type=faq          → hidden = true
 *   переклад без колонки `type`      → hidden = false
 * `requireAll` робить кожен ключ обовʼязковим, тож відсутнє поле це не
 * «умова не підійшла», а «умова не виконалась» — завжди.
 *
 * Тобто форма перекладу показувала б `items` і `cta_label` при будь-якому
 * типі, а скрипт друкував би, що сховав їх. Друкований рядок — підпис,
 * а не перевірка.
 *
 * Наслідок для картки сказано вголос, а не замовчано: пункт 3 «Способу
 * перевірки» виконується для полів СЕКЦІЇ (`image_url`, `cta_href`) і
 * НЕ виконується для полів перекладу. Щоб виконувався, тип мусив би
 * лежати в рядку перекладу — це зміна моделі даних, не цього скрипта.
 */

/** Пропущене на кроці 3 — щоб прогін почервонів, але після кроку 4. */
const conditionsSkipped = [];

/**
 * Поля колекції, які справді мають колонку в базі.
 *
 * 🔴 ЧОМУ ЧИТАЄМО ПЕРЕД ЗАПИСОМ, А НЕ ЛОВИМО 404.
 *
 * `PATCH /fields/<колекція>/<поле>` для неіснуючої КОЛОНКИ не віддає
 * 404 — він віддає 200 і заводить рядок у `directus_fields`. Тобто
 * гілка «no such field, skipped» була мертвим кодом, а в адмінці
 * зʼявилось би поле, якому нема куди писати. Це той самий вендорський
 * почерк, що й у `PATCH /collections/<name>`, який замість 404 створює
 * meta-only «папку», — і `setCollectionMeta` нижче вже читає перед
 * записом саме тому.
 *
 * 🔴 А неіснуюча КОЛЕКЦІЯ дає 403, а не 404 (`collection-exists`
 * піднімає ForbiddenError). Тобто перевірка `includes('404')` не
 * спіймала б і її: виняток летів би далі й валив `main()` ДО кроку 4,
 * лишаючи політики й ролі неоновленими. Саме так поводився б інстанс,
 * що відстав на одну міграцію.
 */
async function realFields(collection) {
  try {
    const list = await api('GET', `/fields/${collection}`);
    return new Set((list ?? []).filter((f) => f.schema).map((f) => f.field));
  } catch (err) {
    conditionsSkipped.push(`${collection} (${String(err).slice(0, 80)})`);
    console.error(`   🔴 ${collection}: колекції немає — умови пропущено`);
    return null;
  }
}

/** Записує умову на поле, яке ТОЧНО існує (перелік дає `realFields`). */
async function setFieldConditions(collection, fields, field, hiddenFor, note) {
  if (!fields.has(field)) {
    conditionsSkipped.push(`${collection}.${field}`);
    console.error(`   🔴 ${collection}.${field}: такої колонки немає`);
    return false;
  }
  const conditions = [
    {
      name: `Сховати для: ${hiddenFor.join(', ')}`,
      rule: { type: { _in: hiddenFor } },
      hidden: true,
    },
  ];
  await api('PATCH', `/fields/${collection}/${field}`, {
    meta: { conditions, note },
  });
  return true;
}


/**
 * CAMP-480 — віджет, підпис і підказка для кожного поля, яке редагує людина.
 *
 * 🔴 НАВІЩО. Заміряно 10.11.2026: у всьому інстансі було налаштовано
 * ЧОТИРИ поля. Решта показувалась редактору як назва колонки з базовим
 * текстовим вводом — `meta_description` замість «Опис для пошуковика»,
 * логічне поле як текст «true/false», тип секції як вільний рядок.
 *
 * 🔴 ОСОБЛИВО `page_sections.type`. Це варчар без CHECK, і код малює
 * лише ті типи, які є в `RENDERERS`. Вільний рядок означає, що редактор
 * може вписати тип, якого рендерер не знає, — і секція мовчки зникне зі
 * сторінки. Випадний список робить цей клас помилки неможливим у
 * джерелі, а не ловить його потім сторожем.
 *
 * 🔴 ЧОГО ТУТ НЕМАЄ: ПІДБІРНИКА ФАЙЛІВ. `image_url` — текстова колонка,
 * а справжній підбірник вимагає звʼязку з `directus_files`, тобто зміни
 * СХЕМИ. Схема живе в міграціях `apps/api` і не робиться звідси (CAMP-89).
 * Тому поки — поле з підказкою, а не обман виглядом.
 */
const FIELD_META = {
  pages: {
    slug: { interface: 'input', note: '🔴 Адреса сторінки. Зміниш — усі посилання на неї обірвуться.' },
    // 🔴 ВАРІАНТИ ЗАДАНІ ЯВНО. `select-dropdown` без `choices` дає
    // редактору ПОРОЖНІЙ список: поле виглядає налаштованим і не дає
    // вписати нічого. Значення взяті з бази, не з памʼяті — `pages.type`
    // має `page` і `post`, а `pages_status_enum` — чотири стани.
    type: {
      interface: 'select-dropdown',
      note: 'Сторінка чи допис. Верстка та сама, різниця в переліках.',
      options: {
        choices: [
          { text: 'Сторінка', value: 'page' },
          { text: 'Допис блогу', value: 'post' },
          // CAMP-469: рядок країни кемпінгів. Слаг = код країни, а сам
          // рядок лише тримає зображення її банера.
          { text: 'Країна кемпінгів (camping-country)', value: 'camping-country' },
        ],
      },
    },
    status: {
      interface: 'select-dropdown',
      note: '🔴 Лише `published` видно читачеві. Решта прибирає сторінку з сайту.',
      options: {
        choices: [
          { text: 'Опубліковано', value: 'published' },
          { text: 'Чернетка', value: 'draft' },
          { text: 'На перевірці', value: 'review' },
          { text: 'В архіві', value: 'archived' },
        ],
      },
    },
    published_at: { interface: 'datetime', note: 'Допис із майбутньою датою читачеві не видно.' },
    noindex: { interface: 'boolean', note: 'Заборонити пошуковикам індексувати цю сторінку.' },
    sort: { interface: 'input', note: 'Порядок у переліках.' },
    author_name: { interface: 'input', note: 'Підпис під дописом. Порожньо — підпису немає.' },
    // 🔴 CAMP-464. Мітки на картці допису й на його сторінці.
    tags: {
      interface: 'tags',
      note: 'Теги допису: до чотирьох, кожен до 24 символів. Порожньо — тегів немає.',
    },
    // 🔴 CAMP-469. Для сторінок типу «camping-country», «post» і (рішення
    // власника 16.11.2026) «photo-slot» — слот фото на шаблоні сайту; в
    // інших типів це поле ні на що не впливає.
    banner_image_url: {
      interface: 'input',
      note:
        'Власне фото країни для банера (тип camping-country), обкладинка допису блогу (тип post; тоді лише шлях від кореня сайту, напр. /banners/lake.webp) або фото слота на шаблоні сайту (тип photo-slot; слаг = ключ слота, напр. route-hero). Завантаж файл у «File Library», відкрий його й встав сюди ' +
        'адресу файла (закінчується на /assets/…) або його id. Можна й шлях від кореня сайту, напр. /banners/slovenia.jpg. ' +
        'Лише JPEG, PNG, WebP, AVIF або GIF до 4 МБ; SVG не приймається. Порожньо — банер без фото, як зараз. ' +
        '🔴 Лише ВАШЕ фото місця: сток і згенеровані картинки не можна.',
    },
  },
  page_translations: {
    title: { interface: 'input', note: 'Заголовок, який читач бачить угорі сторінки.' },
    meta_title: { interface: 'input', note: 'Заголовок у вкладці браузера й у видачі пошуку.' },
    meta_description: { interface: 'input-multiline', note: 'Опис під посиланням у видачі пошуку.' },
    banner_image_alt: {
      interface: 'input',
      note: 'Що на фото банера, одним реченням — для незрячих читачів. Порожньо — фото вважається прикрасою.',
    },
    banner_ticker: {
      interface: 'input',
      note: 'Великий напис, що біжить по банеру (напр. PLANNING). Одне-два слова. Порожньо — заголовок сторінки великими літерами.',
    },
  },
  page_sections: {
    type: {
      interface: 'select-dropdown',
      note: '🔴 Лише ці типи вміє малювати код. Інший — секція зникне зі сторінки.',
      options: {
        choices: [
          { text: 'Текст (prose)', value: 'prose' },
          { text: 'Заклик до дії (cta)', value: 'cta' },
          { text: 'Картки (cards)', value: 'cards' },
          { text: 'Банер (hero)', value: 'hero' },
          { text: 'Кроки (steps)', value: 'steps' },
          { text: 'Країни з паливом (fuel-countries)', value: 'fuel-countries' },
          // CAMP-464: секції каталогу для «Про нас» і «Контактів».
          { text: 'Текст + фото (image-with-text)', value: 'image-with-text' },
          { text: 'Картки зі значками (features)', value: 'features' },
          { text: 'Питання й відповіді (faq)', value: 'faq' },
          { text: 'Картка з кнопкою (card)', value: 'card' },
          // CAMP-488. Три типи головної. Слайд — ОДИН рядок на слайд (заголовок,
          // текст, кнопка, картинка — звичайні поля); слайдів може бути скільки
          // завгодно. Тексти слайда й рядка «текст + фото» — звичайний текст.
          { text: 'Слайд головної (slide)', value: 'slide' },
          { text: 'Пошукове поле (search)', value: 'search' },
          { text: 'Текст + фото (image-text)', value: 'image-text' },
        ],
      },
    },
    visible: { interface: 'boolean', note: 'Зняти — секція зникне зі сторінки, але лишиться тут.' },
    sort: { interface: 'input', note: 'Порядок секцій на сторінці.' },
    image_url: {
      interface: 'input',
      note: '🔴 Поки адреса картинки рядком, не вибір файла: підбірник вимагає зміни схеми (CAMP-480).',
    },
    cta_href: { interface: 'input', note: 'Куди веде кнопка. Відносний шлях, напр. /guides.' },
    variant: {
      interface: 'input',
      note:
        'Різновид оформлення секції. Порожньо — звичайний. ' +
        'Для «Текст + фото»: image-right ставить фото праворуч. ' +
        'Для «Картки зі значками»: stack — картки одна під одною. ' +
        'Для тексту: lead — великий заголовок вступу.',
    },
    slot: { interface: 'input', note: 'Де секція стоїть на сторінці. Порожньо — за типом.' },
  },
  page_section_translations: {
    heading: { interface: 'input', note: 'Заголовок секції.' },
    subheading: { interface: 'input', note: 'Підзаголовок під ним.' },
    body: { interface: 'input-rich-text-md', note: 'Основний текст. Markdown.' },
    image_alt: { interface: 'input', note: '🔴 Опис картинки для тих, хто її не бачить. Не підпис.' },
    cta_label: { interface: 'input', note: 'Напис на кнопці.' },
    items: {
      interface: 'input-code',
      note:
        '🔴 JSON. Форму задає тип секції; помилка тут прибирає секцію. ' +
        'Картки зі значками: [{"title","text","icon"(mail, shield, database, clock, alert, info),"href"(наша сторінка або mailto:)}]. ' +
        'Питання й відповіді: [{"term":"питання","text":"відповідь"}].',
    },
  },
  site_settings_translations: {
    tagline: { interface: 'input', note: 'Опис сайту за замовчуванням: вкладка браузера й видача пошуку.' },
    footer_note: { interface: 'input-multiline', note: 'Речення під назвою в підвалі.' },
  },
};

/**
 * Записує віджет і підказку полю, яке ТОЧНО має колонку в базі.
 *
 * 🔴 `PATCH` ЗЛИВАЄ `meta`, А НЕ ЗАМІНЮЄ ЙОГО — заміряно 10.11.2026.
 * Крок 3 ставить `conditions`, цей крок біжить ПІСЛЯ нього й пише лише
 * `interface`/`note`. Після прогону `cta_href` і `image_url` зберегли
 * свої умови, тобто попередній вміст не стерся. Якби замінював —
 * умовні поля тихо перестали б ховатись, і жоден тест цього не ловить.
 */
async function setFieldMeta(collection, fields, field, meta) {
  if (!fields.has(field)) {
    conditionsSkipped.push(`${collection}.${field} (віджет: колонки немає)`);
    console.error(`   🔴 ${collection}.${field}: такої колонки немає`);
    return false;
  }
  await api('PATCH', `/fields/${collection}/${field}`, { meta });
  return true;
}


const READ_WRITE = ['read', 'create', 'update'];

async function main() {
  await login();
  console.log('✅ admin login\n');

  // 🔴 ТУТ ХОЧЕТЬСЯ ДОПИСАТИ «А ЗАЙВІ РЕЄСТРАЦІЇ ВИДАЛИТИ». НЕ ДОПИСУЙ.
  //
  // Я збирався це зробити 20.10.2026, рахуючи бюджет колекцій (ліміт
  // Core — 25, заміряно 21 зареєстровану; шість нових колекцій моделі
  // контенту дають 27). Три службові таблиці виглядали як очевидні
  // кандидати на звільнення місця: `migrations`, `osm_camping_staging`,
  // `spatial_ref_sys`.
  //
  // Код вендора каже інше — `@directus/api`, `services/collections.js`,
  // `deleteOne()`, і це його власний коментар:
  //
  //     Delete a single collection This will delete the table and all
  //     records within.
  //
  //     if (collectionToBeDeleted.schema)
  //       await trx.schema.dropTable(collectionKey);
  //
  // Тобто `DELETE /collections/:key` ДРОПАЄ ТАБЛИЦЮ. Прапорця «зняти
  // лише реєстрацію» немає. Цей скрипт ідемпотентний і в заголовку
  // запрошує запускати його скільки завгодно разів — отже такий крок
  // зніс би журнал міграцій TypeORM, проміжну таблицю імпорту OSM і
  // нутрощі PostGIS на ПЕРШОМУ ж прогоні, мовчки й успішно.
  //
  // Реєстрацію можна зняти лише видаленням рядка в
  // `directus_collections` напряму, і це окреме рішення: ми лізли б у
  // чужий стан. Доступ від реєстрації не залежить — його тримають явні
  // гранти (`directus_permissions`: 40 рядків на 15 колекцій, і для
  // жодної службової таблиці немає жодного).
  console.log('1. Hiding collections nobody should edit here');
  for (const [name, note] of Object.entries(HIDDEN)) {
    const ok = await setCollectionMeta(name, { hidden: true, note });
    if (ok) console.log(`   🔒 ${name}`);
  }

  console.log('\n2. Labelling the collections editors do use');
  for (const [group, label] of [
    [CONTENT, 'content'],
    [READ_ONLY, 'read-only'],
    [MODERATION, 'moderation'],
  ]) {
    for (const [name, { editable: _editable, ...meta }] of Object.entries(group)) {
      const ok = await setCollectionMeta(name, { hidden: false, ...meta });
      if (ok) console.log(`   ${label.padEnd(10)} ${name}`);
    }
  }

  console.log('\n3. Conditional fields — one collection, many section types');
  const sectionFields = await realFields('page_sections');
  let applied = 0;
  if (sectionFields) {
    for (const [field, { hiddenFor, note }] of Object.entries(
      SECTION_FIELD_CONDITIONS,
    )) {
      const ok = await setFieldConditions(
        'page_sections',
        sectionFields,
        field,
        hiddenFor,
        note,
      );
      if (ok) {
        applied += 1;
        console.log(
          `   page_sections.${field} hidden for: ${hiddenFor.join(', ')}`,
        );
      }
    }
  }


  // 🔴 КРОК 3b — ВІДЖЕТИ. Окремо від умов вище: умова ховає поле за
  // типом секції, віджет каже, ЯК його редагувати. Пропущене тут
  // потрапляє в той самий перелік і так само червонить прогін.
  console.log('\n3b. Field widgets, labels and notes (CAMP-480)');
  let widgets = 0;
  let widgetsWanted = 0;
  for (const [collection, spec] of Object.entries(FIELD_META)) {
    const have = await realFields(collection);
    if (!have) continue;
    for (const [field, meta] of Object.entries(spec)) {
      widgetsWanted += 1;
      if (await setFieldMeta(collection, have, field, meta)) widgets += 1;
    }
  }
  // 🔴 ЗНАМЕННИК ДРУКУЄТЬСЯ. «Виставлено 40» без «із 40» не відрізнити
  // від «виставлено 40 із 60».
  console.log(`   виставлено ${widgets} віджетів із ${widgetsWanted}`);

  // 🔴 ПРИБИРАЄМО УМОВИ, ЯКІ РАНІШЕ ПОСТАВИВ ЦЕЙ-ТАКИ СКРИПТ.
  //
  // Прибрати запис у коді — це половина виправлення: на інстансах, де
  // скрипт уже відпрацював, мертві умови ЛИШАЮТЬСЯ. Заміряно 20.10.2026
  // на живому Directus — обидві на місці:
  //   page_section_translations.items     → rule {"type":{"_in":["hero"]}}
  //   page_section_translations.cta_label → rule {"type":{"_in":["faq"]}}
  //
  // Вони нешкідливі рівно тому, що не спрацьовують ніколи (колонки
  // `type` у перекладі немає). Але людина, яка відкриє налаштування
  // поля, побачить умову й вирішить, що та працює — тобто стан інстанса
  // суперечив би і коду, і картці. Конфігурація, яку запускають
  // повторно, мусить приводити інстанс до наміру, а не лише перестати
  // псувати його далі.
  // 🔴 І `note` РАЗОМ З УМОВОЮ, А НЕ САМУ УМОВУ.
  //
  // Перша редакція цього блоку знімала лише `conditions` — і це було
  // гірше за половину виправлення. Та сама перша редакція писала
  // ОБИДВА поля одним PATCH (`meta: { conditions, note }`), а у
  // `directus_fields` це РІЗНІ колонки, тож часткове оновлення
  // (`updateField` → `itemsService.updateOne`) лишає `note` на місці.
  //
  // Заміряно після зняття самих умов:
  //   items     conditions=null  note="…У hero їх немає."
  //   cta_label conditions=null  note="Підпис кнопки; у FAQ кнопки немає."
  //
  // Тобто я прибирав артефакт, який видно лише адміну в Data Model, і
  // лишав той, який бачить КОЖЕН редактор у формі: поле `items` тепер
  // видиме завжди, а під ним підказка «у hero їх немає». Підказка, що
  // суперечить тому, що людина бачить очима, гірша за її відсутність.
  const DEAD_ON_TRANSLATIONS = ['items', 'cta_label'];
  const translationFields = await realFields('page_section_translations');
  let cleared = 0;
  if (translationFields) {
    for (const field of DEAD_ON_TRANSLATIONS) {
      // 🔴 ВІДСУТНЄ ПОЛЕ — ЦЕ ПОДІЯ, А НЕ `continue`.
      //
      // Єдиний випадок, заради якого цей блок існує, — інстанс
      // розійшовся з кодом. Тихо пропустити його означало б мовчки
      // лишити мертву умову саме там, де вона найімовірніша.
      if (!translationFields.has(field)) {
        conditionsSkipped.push(`page_section_translations.${field} (немає)`);
        console.error(
          `   🔴 page_section_translations.${field}: такої колонки немає — ` +
            'мертву умову не знято',
        );
        continue;
      }
      await api('PATCH', `/fields/page_section_translations/${field}`, {
        meta: { conditions: null, note: null },
      });
      cleared += 1;
    }
  }

  // 🔴 ЛІЧИЛЬНИК, А НЕ РЯДОК «ЗНЯТО». Друкований рядок зʼявлявся після
  // будь-якого 200 — зокрема на свіжому інстансі, де умови не було
  // ніколи. Це рівно те, що забороняє коментар нижче.
  if (translationFields && cleared !== DEAD_ON_TRANSLATIONS.length) {
    conditionsSkipped.push(
      `знято ${cleared} мертвих умов із ${DEAD_ON_TRANSLATIONS.length}`,
    );
  } else if (translationFields) {
    console.log(
      `   page_section_translations: знято ${cleared} мертвих умов ` +
        `(conditions + note) із ${DEAD_ON_TRANSLATIONS.length}`,
    );
  }

  // 🔴 ЛІЧИМО ЗРОБЛЕНЕ І ЗВІРЯЄМО З НАМІРОМ, А НЕ ДРУКУЄМО ПІДСУМОК.
  //
  // Рядок «hidden for: faq» друкувався б і тоді, коли `PATCH` завів
  // поле-привид замість налаштувати наявне. Друкований підсумок — це
  // підпис, а не перевірка; перевірка це ЛІЧИЛЬНИК, звірений із
  // константою, з якої й будувався перелік.
  const wanted = Object.keys(SECTION_FIELD_CONDITIONS).length;
  if (sectionFields && applied !== wanted) {
    conditionsSkipped.push(`виставлено ${applied} умов із ${wanted}`);
  }

  console.log('\n4. Policies and roles');

  // --- Editor -------------------------------------------------------------
  const editorPolicy = await upsertPolicy(
    'Editor',
    'Writes guides, legal pages, camper types and city pages. Reads campsites and routes. Cannot see users, trips or the OSM staging table.',
  );
  const editorGrants = [
    ...Object.keys(CONTENT).flatMap((c) =>
      READ_WRITE.map((action) => ({ collection: c, action })),
    ),
    ...Object.keys(READ_ONLY).map((c) => ({ collection: c, action: 'read' })),
  ];
  const editorRefused = await setPermissions(editorPolicy, editorGrants);
  const editorRole = await upsertRole('Editor', 'Editorial content');
  await linkPolicy(editorRole, editorPolicy);
  console.log(`   Editor    ${editorGrants.length} grants`);

  // --- Moderator ----------------------------------------------------------
  // Deliberately cannot delete: a rejected photo keeps its reason and its
  // audit trail. Deleting the row would erase why it was rejected, and the
  // submitter is shown that reason (CAMP-86).
  const modPolicy = await upsertPolicy(
    'Moderator',
    'Approves or rejects photos and reviews. Read-only everywhere else. Cannot delete — a rejection has to keep its reason.',
  );
  const modGrants = [
    ...Object.entries(MODERATION).flatMap(([c, { editable }]) => [
      { collection: c, action: 'read' },
      { collection: c, action: 'update', fields: editable },
    ]),
    ...Object.keys(READ_ONLY).map((c) => ({ collection: c, action: 'read' })),
  ];
  const modRefused = await setPermissions(modPolicy, modGrants);
  const modRole = await upsertRole('Moderator', 'Photo and review moderation');
  await linkPolicy(modRole, modPolicy);
  console.log(`   Moderator ${modGrants.length} grants`);

  const refused = [...editorRefused, ...modRefused];
  if (refused.length > 0) {
    console.error(
      `\n   🔴 ${refused.length} field-level grant(s) NOT created:\n` +
      refused.map((r) => `        ${r}\n`).join('') +
      `\n      Narrowing a permission to named fields needs the licence key,\n` +
      `      and this run has none (free Core tier). The previous version of\n` +
      `      this script widened them to the whole collection instead — which\n` +
      `      gave a moderator every field, quietly. We now refuse instead.\n` +
      `\n      Fix it one of two ways, not by ignoring this:\n` +
      `        • set LICENSE_KEY (the grant is approved — CAMP-62), or\n` +
      `        • decide those roles do not exist on this environment.`,
    );
    process.exitCode = 1;
  }

  const all = await api('GET', '/collections');
  const ours = all.filter((c) => !c.collection.startsWith('directus_'));

  // 🔴 `!c.meta?.hidden` ІСТИННЕ ДЛЯ НЕЗАРЕЄСТРОВАНОЇ ТАБЛИЦІ, бо
  // `undefined?.hidden` це `undefined`. Попередня редакція через це
  // рахувала незареєстровані як «видимі» й друкувала 39 там, де
  // насправді 23 — рівно той клас помилки, який коментар нижче
  // оголошував виправленим. Знайшла рецензія PR #296.
  //
  // «Видима» має сенс лише для зареєстрованої: незареєстрована не
  // видима й не прихована, її в адмінці просто немає.
  const visible = ours.filter((c) => c.meta && !c.meta.hidden).length;

  // 🔴 ЗАРЕЄСТРОВАНІ — ЦЕ НЕ ТАБЛИЦІ. Попередня редакція друкувала
  // «N visible collections of M tables», де M це всі не-directus
  // таблиці. Ліміт ліцензії рахує інше: лише ті, що МАЮТЬ рядок у
  // `directus_collections`, тобто `meta !== null`. Заміряно 20.10.2026
  // на локальній базі: 41 таблиця, з них зареєстровано 21.
  //
  // Різниця не академічна: за старим числом ми б думали, що впираємось
  // у ліміт удвічі раніше, ніж насправді, — і навпаки, після переїзду
  // таблиць у базу без реєстрації не помітили б запасу.
  // 🔴 РАХУЄМО ТЕ САМЕ, ЩО Й ВЕНДОР, А НЕ СХОЖЕ.
  //
  // Ліміт перевіряє `getActiveCollections` у
  // `@directus/api/.../license/entitlements/lib/collections.js`, і він
  // відкидає «папки»: `isFolder = collection.schema === null`. Тобто
  // колекція-порожнявка (meta є, таблиці немає) місця в ліміті НЕ
  // займає.
  //
  // Попередня редакція рахувала за самим лише `c.meta` і завищувала.
  // Рецензія PR #296 заміряла на одному інстансі в один момент: мій
  // лічильник казав 28 і «перебір на 3», вендорський — 27. При одній
  // порожнявці на стелі скрипт падав би на стані, який ліцензія
  // дозволяє, і число «на скільки перебір» в інструкції оператору було
  // б неправильним.
  //
  // Мій же коментар вище стверджував протилежне — що порожнявка
  // з'їдає місце «точно так само». Це було неправдою, і сторож її
  // успадкував.
  const registered = ours
    .filter((c) => c.meta && c.schema)
    .map((c) => c.collection);

  // Порожнявки все одно варто назвати: вони нічого не коштують, але
  // означають, що хтось зареєстрував ім'я без таблиці.
  const folders = ours.filter((c) => c.meta && !c.schema).map((c) => c.collection);
  if (folders.length > 0) {
    console.warn(
      `   ⚠️  ${folders.length} registered name(s) without a table ` +
      `(not counted against the licence): ${folders.join(', ')}`,
    );
  }

  // 🔴 ЦЕ ВИМІР, А НЕ ПІДПИС. Попередня редакція друкувала
  // `Object.keys(NOT_REGISTERED).length` — тобто скільки імен я ВПИСАВ,
  // а не скільки їх справді поза реєстром. На оновленні вже
  // налаштованого інстансу вона буквально казала «4 deliberately
  // unregistered» і за два рядки перелічувала три з них серед
  // зареєстрованих. Знайшла рецензія PR #296; у мене про цей клас є
  // власний запис, і я все одно його повторив.
  const stillRegistered = Object.keys(NOT_REGISTERED).filter((n) =>
    registered.includes(n),
  );

  console.log(
    `\n✅ done — ${visible} visible, ${registered.length} registered, ` +
    `${ours.length} tables, ` +
    `${Object.keys(NOT_REGISTERED).length - stillRegistered.length} ` +
    `of ${Object.keys(NOT_REGISTERED).length} deliberately unregistered\n`,
  );

  if (stillRegistered.length > 0) {
    console.warn(
      `   ⚠️  ${stillRegistered.length} meant to be unregistered but still ` +
      `are: ${stillRegistered.join(', ')}\n` +
      `      This script cannot unregister them — the vendor's DELETE\n` +
      `      drops the table. Remove the row directly:\n` +
      `        DELETE FROM directus_collections WHERE collection IN (...);`,
    );
  }

  // 🔴 СТЕЛЯ ПЕРЕВІРЯЄТЬСЯ ЛИШЕ ТОДІ, КОЛИ ВОНА ДІЄ.
  //
  // MSCL Core дає 25 колекцій. Схвалений Open Innovation Grant її
  // знімає — отже падати при 27 на ліцензованому інстансі означало б
  // червоніти на правильному стані.
  //
  // Але й мовчати не можна: §2.2 і §5.3 угоди кажуть, що ключ помирає
  // разом із нею, і на реакцію є 10 днів. День, коли ключ відпаде, не
  // має бути днем, коли ми вперше дізнаємось, що половина адмінки
  // перетворилась на Inactive.
  //
  // Тому: без ліцензії й понад стелю — ПАДАЄМО з переліком імен; із
  // ліцензією й понад стелю — попереджаємо і називаємо, на скільки
  // саме перебір. `GET /server/info` публічний, облікових даних не
  // потребує й значень не розкриває.
  const CORE_COLLECTION_CAP = 25;
  let licensed = false;
  try {
    const info = await api('GET', '/server/info');
    licensed = Boolean(info?.license?.source);
  } catch {
    // Недоступний `/server/info` — поводимось як без ліцензії, бо
    // запасний шлях мусить падати в бік помітного.
    licensed = false;
  }

  if (registered.length > CORE_COLLECTION_CAP) {
    const over = registered.length - CORE_COLLECTION_CAP;
    const names = registered.sort().join(', ');
    if (licensed) {
      // 🔴 ГРАНТ — ЗАПОБІЖНИК, А НЕ ДОЗВІЛ ВИТРАЧАТИ МІСЦЯ. Рішення
      // власника 11.11.2026: «ти ж маєш ліміт в колекціях 25 і вже
      // наробив 27… треба тримати межу».
      //
      // Попередня редакція тут лише ПОПЕРЕДЖАЛА, бо ключ гранту стелю
      // підіймає. Саме так 25 непомітно стало 27: кожен прогін друкував
      // жовтий рядок, прогін лишався успішним, і ніхто не зупинявся.
      // Попередження, яке нічого не зупиняє, — це не сторож.
      //
      // Активацій гранту пʼять, і вони згорають назавжди. Витративши їх
      // на 27 колекціях, ми втратимо дві в ОДИН день без попередження.
      console.error(
        `\n   🔴 ${registered.length} registered collections — ` +
        `${over} over the Core cap of ${CORE_COLLECTION_CAP}.\n` +
        `      Ключ гранту стелю підіймає, але межу тримаємо самі: коли\n` +
        `      активації скінчаться, ${over} з них перестане працювати\n` +
        `      в ОДИН день. Зареєстровані:\n        ${names}\n` +
        `\n      🔴 Місце НЕ звільняють видаленням колекції: вендорський\n` +
        `      DELETE /collections/:key дропає ТАБЛИЦЮ. Зняти реєстрацію —\n` +
        `      видалити рядок у directus_collections.`,
      );
      process.exitCode = 1;
    } else {
      console.error(
        `\n   🔴 ${registered.length} registered collections on an\n` +
        `      UNLICENSED instance — the Core cap is ${CORE_COLLECTION_CAP}.\n` +
        `      ${over} collection(s) over. Registered:\n        ${names}\n` +
        `\n      🔴 DO NOT free space by deleting collections: the vendor's\n` +
        `      DELETE /collections/:key drops the TABLE (see the note in\n` +
        `      step 1). Unregister by removing the row in\n` +
        `      directus_collections, or set LICENSE_KEY.`,
      );
      process.exitCode = 1;
    }
  }

  // 🔴 ПРОПУЩЕНЕ НА КРОЦІ 3 ЧЕРВОНИТЬ ПРОГІН — АЛЕ ПІСЛЯ КРОКУ 4.
  //
  // Кинути виняток одразу означало б лишити політики й ролі
  // неоновленими через те, що відстала одна міграція. Тому крок 3 не
  // валить прогін на місці, а запамʼятовує; робота доводиться до кінця,
  // і лише тоді прогін оголошується невдалим. Мовчазний пропуск був би
  // гіршим за обидва варіанти.
  if (conditionsSkipped.length) {
    console.error(
      `\n   🔴 Крок умовних полів виконано НЕ ПОВНІСТЮ (${conditionsSkipped.length}):\n` +
        conditionsSkipped.map((x) => `        ${x}`).join('\n') +
        '\n      Крок 4 виконано. Прогін червоний саме через це.',
    );
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('\n❌', err.message);
  process.exitCode = 1;
});
