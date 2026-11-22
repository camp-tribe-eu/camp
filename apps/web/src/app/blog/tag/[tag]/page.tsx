import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { alternatesFor } from '@/lib/i18n';
import { postList, postsWithTag, tagPills } from '@/lib/posts';
import BlogIndexView, {
  blogTagPath,
} from '@/components/blog-index';

// CAMP-445/5 — a tag's page of the blog: a real address behind each filter
// pill, kept out of the index (near-duplicate of /blog) and the sitemap. The tag set is derived from the posts, so an unknown tag is a 404,
// not an empty catalogue with a 200.
export async function generateStaticParams() {
  return tagPills(await postList()).map((p) => ({ tag: p.slug }));
}

/** The slug as the pills carry it (the URL may percent-encode it). */
function decode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tag: string }>;
}): Promise<Metadata> {
  const slug = decode((await params).tag);
  const pill = tagPills(await postList()).find((p) => p.slug === slug);
  if (!pill) return { title: 'Not found' };
  return {
    title: `Posts tagged ${pill.label}`,
    alternates: alternatesFor(blogTagPath(slug)),
    robots: { index: false, follow: true },
  };
}

export default async function BlogTagPage({
  params,
}: {
  params: Promise<{ tag: string }>;
}) {
  const slug = decode((await params).tag);
  const all = await postList();
  const posts = postsWithTag(all, slug);
  if (posts.length === 0) notFound();
  return <BlogIndexView all={all} posts={posts} page={1} tag={slug} />;
}
