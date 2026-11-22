import { expect, test } from '@playwright/test';
import BlogIndexView from '../../src/components/blog-index';
import { postsWithTag, tagPills, type PostSummary } from '../../src/lib/posts';
import TagPage, { generateMetadata } from '../../src/app/blog/tag/[tag]/page';
import { renderAsyncComponent, renderComponent } from './render-component';

// CAMP-445/5 — tag pills of the blog index, read from the SERVED HTML.

const post = (i: number, tags: string[]): PostSummary => ({
  slug: `post-${i}`,
  title: `Post ${i}`,
  summary: null,
  publishedAt: '2026-10-01T00:00:00.000Z',
  authorName: null,
  coverUrl: null,
  coverAlt: null,
  tags,
});

const all = [post(1, ['Van life', 'Gear']), post(2, ['Van life']), post(3, [])];

const pillsHtml = (html: string) =>
  html.match(/<nav[^>]*data-testid="blog-tag-pills"[\s\S]*?<\/nav>/)?.[0] ?? '';
const pillLinks = (html: string) =>
  [...pillsHtml(html).matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)</g)].map(
    (m) => [m[1], m[2]],
  );

test.describe('blog tag pills', () => {
  test('All + one real link per tag that has posts; nothing for absent tags', () => {
    const html = renderComponent(BlogIndexView, { all, posts: all, page: 1 });
    expect(pillLinks(html)).toEqual([
      ['/blog', 'All'],
      ['/blog/tag/gear', 'Gear'],
      ['/blog/tag/van-life', 'Van life'],
    ]);
    expect(pillsHtml(html)).not.toContain('Hiking');
  });

  test('a tag with no posts gets no pill (derived from data)', () => {
    const only = [post(1, ['Gear'])];
    expect(tagPills(only).map((p) => p.slug)).toEqual(['gear']);
    expect(tagPills([post(3, [])])).toEqual([]);
  });

  test('no tags at all: no pill row', () => {
    const html = renderComponent(BlogIndexView, {
      all: [post(3, [])],
      posts: [post(3, [])],
      page: 1,
    });
    expect(html).not.toContain('blog-tag-pills');
  });

  test('active pill carries aria-current, index marks All, tag page filters', () => {
    const index = renderComponent(BlogIndexView, { all, posts: all, page: 1 });
    expect(pillsHtml(index).match(/aria-current="page"/g)).toHaveLength(1);
    expect(pillsHtml(index)).toMatch(/<a aria-current="page"[^>]*href="\/blog">All</);

    const tagged = renderComponent(BlogIndexView, {
      all,
      posts: postsWithTag(all, 'gear'),
      page: 1,
      tag: 'gear',
    });
    const active = pillsHtml(tagged).match(/<a [^>]*aria-current="page"[^>]*>[^<]*</g) ?? [];
    expect(active).toHaveLength(1);
    expect(active[0]).toContain('/blog/tag/gear');
    expect((tagged.match(/<li class="ct-post"/g) ?? []).length).toBe(1);
  });
});

test.describe('tag slugs', () => {
  test('non-ASCII tags keep a pill and a slug', () => {
    const slugs = tagPills([post(1, ['Кемпінг', 'Ελλάδα', 'Café'])]).map((p) => p.slug);
    expect(slugs.sort()).toEqual(['cafe', 'ελλαδα', 'кемпінг'].sort());
    expect(slugs.every((s) => s !== '')).toBe(true);
  });

  test('C++ and C# never merge, and the numbering ignores post order', () => {
    const a = tagPills([post(1, ['C++']), post(2, ['C#'])]);
    const b = tagPills([post(2, ['C#']), post(1, ['C++'])]);
    expect(a).toHaveLength(2);
    expect(new Set(a.map((p) => p.slug)).size).toBe(2);
    expect(a.map((p) => [p.label, p.slug]).sort()).toEqual(b.map((p) => [p.label, p.slug]).sort());
  });

  test('Van life and van-life are two tags; Gear and gear are one', () => {
    expect(tagPills([post(1, ['Van life']), post(2, ['van-life'])])).toHaveLength(2);
    expect(tagPills([post(1, ['Gear']), post(2, ['gear'])])).toHaveLength(1);
  });

  test('each pill filters to its own posts only; URLs are encoded', () => {
    const ps = [post(1, ['C++']), post(2, ['C#']), post(3, ['Кемпінг'])];
    for (const pill of tagPills(ps)) expect(postsWithTag(ps, pill.slug)).toHaveLength(1);
    const html = renderComponent(BlogIndexView, { all: ps, posts: ps, page: 1 });
    expect(html).toContain(`href="/blog/tag/${encodeURIComponent('кемпінг')}"`);
    const [slug] = tagPills([post(3, ['Кемпінг'])]).map((p) => p.slug);
    expect(postsWithTag(ps, encodeURIComponent(slug))).toHaveLength(1);
  });
});

test.describe('tag page module', () => {
  const posts = [post(1, ['Gear']), post(2, ['Van life']), post(3, [])];
  const api = { '/posts': { body: { posts } } };

  async function withApi(run: () => Promise<void>) {
    const real = globalThis.fetch;
    globalThis.fetch = ((url: string) => {
      const path = new URL(String(url)).pathname;
      const hit = (api as Record<string, { body: unknown }>)[path];
      return Promise.resolve(new Response(JSON.stringify(hit?.body ?? []), { status: 200, headers: { 'content-type': 'application/json' } }));
    }) as typeof fetch;
    try { await run(); } finally { globalThis.fetch = real; }
  }

  test('serves only that tag, with its own H1, noindex', async () => {
    await withApi(async () => {
      const html = await renderAsyncComponent(TagPage, { params: Promise.resolve({ tag: 'gear' }) });
      expect(html).toContain('/blog/post-1"');
      expect(html).not.toContain('/blog/post-2"');
      expect(html).not.toContain('/blog/post-3"');
      expect(html).toMatch(/<h1[^>]*>Posts tagged Gear<\/h1>/);
      const meta = await generateMetadata({ params: Promise.resolve({ tag: 'gear' }) });
      expect(meta.robots).toEqual({ index: false, follow: true });
      expect(meta.title).toBe('Posts tagged Gear');
    });
  });

  test('unknown tag is a 404, not an empty catalogue', async () => {
    await withApi(async () => {
      await expect(
        renderAsyncComponent(TagPage, { params: Promise.resolve({ tag: 'hiking' }) }),
      ).rejects.toThrow();
    });
  });
});
