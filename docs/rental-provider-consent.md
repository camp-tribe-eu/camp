# Згода прокатних компаній на показ (CAMP-534)

Рішення власника: поки сайт закритий, видно всі 36 компаній. У **публічному**
режимі (`NEXT_PUBLIC_SITE_MODE=public`) видно лише тих, у кого заповнена дата
згоди. Порожня дата — компанії немає ніде: ні в каталозі, ні на власній
сторінці (там 404), ні у виборі оренди, ні в `llms.txt`, ні в розмітці.

## Мануал для власника: записати згоду компанії

1. Відкрий адмінку Directus і увійди.
2. У лівому меню відкрий **Rental providers**.
3. Знайди компанію (поле пошуку зверху) і відкрий її картку.
4. У полі **Consent At** обери дату, коли компанія дала згоду.
5. У полі **Consent Ref** встав, де лежить доказ: номер листа або посилання.
6. Натисни галочку **Save** (праворуч угорі).

Хто дав згоду — той з'явиться на сайті після наступної збірки (сторінки
кешуються до доби; публічна збірка читає дані під час побудови).

### Як перевірити

- У Directus відкрий **Rental providers** і відсортуй за **Consent At**: порожні —
  це компанії, яких публічний сайт не покаже.
- Після збірки з `NEXT_PUBLIC_SITE_MODE=public` запусти (див. нижче) сторожа:
  останній рядок `shown N of T, without consent M` каже, скільки компаній
  видно з усіх. `N` не може перевищувати `T − M`.

## Для того, хто викладає (release)

Міграція `1798060000000-RentalProviderConsent` лише додає дві колонки
(`consent_at date`, `consent_ref text`). Усі наявні рядки мають `NULL`, тож
**після викладки публічна збірка не покаже нікого, доки власник не заповнить дати**.

Сторож:

```
# перед відкриттям, на ПУБЛІЧНІЙ збірці (режим називаємо самі)
API_BASE_URL=… node scripts/ci/check-provider-consent.mjs --expect public
# закрита збірка: мають бути видні всі
API_BASE_URL=… node scripts/ci/check-provider-consent.mjs --expect closed
# самоперевірка сторожа (це і йде в CI)
node scripts/ci/check-provider-consent.mjs --self-test
```

`--expect public` викликати у кроці релізу **одразу після** збірки з
`NEXT_PUBLIC_SITE_MODE=public`, поруч із `scripts/seo/check-indexing.mjs
--expect public`. У CI його немає навмисно: ми закриті.

### Рядки Directus, які треба вставити на проді

Колекція `rental_providers` досі **не зареєстрована** в Directus (у
`directus-config.json` її не було), тож власник не мав би що редагувати.
Це +1 до лічильника колекцій: 24 → 25 (стеля Core — 25).

```sql
INSERT INTO directus_collections (collection, icon, hidden, singleton, note)
VALUES ('rental_providers', 'local_shipping', false, false,
        'Прокатні компанії. «Consent At» порожнє — у публічному режимі компанії не видно.');

INSERT INTO directus_fields (collection, field, interface, special, readonly, required, hidden, sort, width)
VALUES
  ('rental_providers', 'consent_at',  'datetime', NULL, false, false, false, NULL, 'half'),
  ('rental_providers', 'consent_ref', 'input',    NULL, false, false, false, NULL, 'half');
```

Далі: `cd apps/cms && node configure.mjs` — видасть Editor права на колекцію.
Щоденний сторож `check-directus-config.mjs --db` до цього червонітиме (файл
знає про колекцію, база ще ні) — це очікувано.
