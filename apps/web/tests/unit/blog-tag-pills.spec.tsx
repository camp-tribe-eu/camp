import { expect, test } from '@playwright/test';
import BlogIndexView from '../../src/components/blog-index';
import { postsWithTag, tagPills, type PostSummary } from '../../src/lib/posts';
import { renderComponent } from './render-component';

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
