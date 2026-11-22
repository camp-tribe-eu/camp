import { MoreForTheTrip } from '@/components/more-for-the-trip';
import type { Metadata } from 'next';
import Link from 'next/link';
import { countryName } from '@/lib/api';
import { byCountry, byTopic, TOPICS, unparsed } from '@/lib/guide-facets';
import { getGuides } from '@/lib/guides';
import { collectionGraph, jsonLdProps } from '@/lib/jsonld';
import { alternatesFor } from '@/lib/i18n';
import { Block } from '@/components/layout';
import { LayeredBanner } from '@/components/layered-banner';
import { PageSections } from '@/components/page-sections';
import { pageContent, tickerOf } from '@/lib/page-content';
import MediaCards from '@/components/media-card';
import { Flag } from '@/components/flag';
import { TopicThumb } from '@/components/topic-thumb';

// CAMP-66 — the guides index. CAMP-210 — the catalogue it had to become.
//
// 🔴 What this section is NOT. The plan called for 100–200 articles on
// wild-camping law, gear and winter camping. We publish none of those,
// and the reason is in the page itself: we would be writing about
// twenty-seven jurisdictions we have not checked, and our own terms
// disclaim exactly that advice. What we can write about is what we
// measured, and that is what is here.
//
// 🔴 AND IT OUTGREW ITS OWN LISTING. This page rendered every guide in
// one flat list, which was right when there were four. Measured on the
// production database on 06.10.2026: **1 268**, all in the single
// category "region". A page of 1 268 links is not a catalogue.
//
// The card's bar is three clicks to any article. A flat list meets that
// on paper — everything is one click away — and fails it in practice,
// because nobody finds one row in 1 268. So the hub lists facets and the
// facet pages list articles: hub → facet → article, two clicks, and
// `guide-facets.spec.ts` asserts over the real corpus that every one of
// the 1 268 appears on both a country page and a topic page.

export const metadata: Metadata = {
  title: 'Guides',
  description:
    'What our data actually says about campsites in each region — including what nobody has recorded.',
  alternates: alternatesFor('/guides'),
};

export default async function GuidesIndex() {
  // 🔴 ДВА ДЖЕРЕЛА, І ПАДІННЯ ОДНОГО НЕ КЛАДЕ СТОРІНКУ. Каталог гідів —
  // наші власні записи; вступ і заголовок — CMS. Без CMS зникає лише
  // вступ.
  const [guides, page] = await Promise.all([
    getGuides(),
    pageContent('guides').catch(() => null),
  ]);
  const countries = byCountry(guides);
  const topics = byTopic(guides);

  // 🔴 Reported, not dropped. A guide whose slug this does not understand
  // belongs to no facet, which means no page links it — an article that
  // exists and cannot be reached. Silence here would look like success.
  const lost = unparsed(guides);

  return (
    <main className="mx-auto max-w-wrap px-4 py-10 xl:px-6">
      <script
        {...jsonLdProps(
          collectionGraph({
            name: 'Guides',
            description:
              'What our data says about campsites in each region, including the gaps.',
            path: '/guides',
            items: topics.map((t) => ({
              name: TOPICS[t.topic],
              path: `/guides/topic/${t.topic}`,
            })),
          }),
        )}
      />

      {/* 🔴 БАНЕР НЕСЕ `h1` (CAMP-460). Той самий хід, що на /tools,
          /about і /contact: заголовок переїхав УСЕРЕДИНУ банера, а не
          продублювався під ним — два `h1` це зламаний обрис.

          Опис у банері — те саме речення, що стояло під заголовком, а
          не нове твердження: воно просто піднялось туди, де його
          читають першим. */}
      <LayeredBanner
        headingLevel={1}
        background={{ src: '/banners/guides.webp' }}
        tickerText={page ? tickerOf(page) : "GUIDES"}
        heading={page?.title ?? 'Guides'}
        description={page?.metaDescription ?? undefined}
        minHeight="min(42svh, 340px)"
        textSize={{ desktop: '140px', mobile: '48px' }}
      />

      {/* 🔴 ВСТУП ІЗ CMS, А НЕ З КОДУ. Вказівка власника 10.11.2026:
          «все має бути динамічним щоб я міг міняти контент на бойовий».
          Заміряно того ж дня: /tools, /about і /contact читали базу, а
          ця сторінка — ні, тож змінити тут бодай слово він не міг.

          🔴 ВІДМОВА БАЗИ НЕ КЛАДЕ СТОРІНКУ. Каталог гідів будується з
          наших власних записів і лишається цілим; без CMS зникає лише
          вступ, а заголовок має запасне значення. Це та сама межа, що
          в мапи на сторінці країни: збій одного джерела прибирає свій
          блок, а не сторінку. */}
      {page && (
        <div className="mt-6">
          <PageSections sections={page.sections} />
        </div>
      )}

      {guides.length === 0 ? (
        // An empty section is worse than no section: it advertises our
        // own backlog. Say so plainly rather than render a bare heading.
        <Block as="p" measure="read" className="mt-8 text-ink-2">There are no guides yet.</Block>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-2">
            {guides.length.toLocaleString('en-GB')} guides across{' '}
            {countries.length} countries.
          </p>

          <section className="mt-10 ct-reveal">
            <h2 className="text-xl md:text-[25px]">By question</h2>
            {/* CAMP-443 (2): the one card of the whole site — picture
                left, title, text, one named button. */}
            <div className="mt-4">
              <MediaCards
                testId="guide-topic-cards"
                columns={3}
                items={topics.map((t) => ({
                  key: t.topic,
                  media: <TopicThumb topic={t.topic} />,
                  title: TOPICS[t.topic],
                  text: `${t.guides.length.toLocaleString('en-GB')} regions`,
                  cta: { href: `/guides/topic/${t.topic}`, label: `Guides: ${TOPICS[t.topic]}` },
                }))}
              />
            </div>
          </section>

          <section className="mt-10 ct-reveal">
            <h2 className="text-xl md:text-[25px]">By country</h2>
            <div className="mt-4">
              <MediaCards
                testId="guide-country-cards"
                columns={3}
                items={countries.map((c) => ({
                  key: c.country,
                  media: <Flag code={c.country} />,
                  title: countryName(c.country),
                  text: `${c.guides.length.toLocaleString('en-GB')} guides`,
                  cta: { href: `/guides/country/${c.country}`, label: `Guides for ${countryName(c.country)}` },
                }))}
              />
            </div>
          </section>

          {lost.length > 0 && (
            <section className="mt-10 ct-reveal">
              <h2 className="text-xl md:text-[25px]">
                Not filed anywhere
              </h2>
              <Block as="p" measure="read" className="mt-2 text-ink-2">
                {lost.length.toLocaleString('en-GB')} of these do not fit the
                shape the catalogue sorts by, so they appear here rather than
                nowhere.
              </Block>
              <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {lost.map((g) => (
                  <li key={g.slug}>
                    <Link
                      href={`/guides/${g.slug}`}
                      className="block rounded-card border border-line-2 bg-surface p-4 hover:border-line-blue"
                    >
                      <span className="font-semibold text-heading">{g.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/* CAMP-443 (4, 9): sections at the bottom — the newest posts and
          two ways on, the same ending as /routes and /tools. */}
      <MoreForTheTrip
        testId="guides-more"
        features={[
          {
            image: { src: '/banners/routes.webp' },
            heading: 'Road trips',
            text: 'Routes across Europe, split into stages with campsites at every stop.',
            cta: { href: '/routes', label: 'See the routes' },
          },
          {
            image: { src: '/banners/camper.webp' },
            heading: 'Rent a camper',
            text: 'Licence classes, weights, tolls and insurance — what hiring a camper commits you to, country by country.',
            cta: { href: '/camper-rental', label: 'Choose a country' },
          },
        ]}
      />
    </main>
  );
}
