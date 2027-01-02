import type { Metadata } from 'next';
import { getPostBySlug } from '@/lib/blog';
import { notFound } from 'next/navigation';
import MDXClient from '@/components/MDXContent';

export async function generateStaticParams() {
  const posts = await (await import('@/lib/blog')).getAllPosts();
  return posts.map(p => ({ slug: p.slug }));
}

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: any }): Promise<Metadata> {
  try {
    const resolvedParams = params && typeof params.then === 'function' ? await params : params;
    const slug = resolvedParams?.slug;
    if (!slug) return { title: { absolute: 'Blog - TennisMyLife' }, robots: { index: false, follow: false } };
    const post = await getPostBySlug(slug);
    if (!post) {
      return {
        title: { absolute: 'Article Not Found - TennisMyLife' },
        robots: { index: false, follow: false },
      };
    }

    const METADATA_BASE = process.env.NEXT_PUBLIC_SITE_ORIGIN ?? 'https://stats.tennismylife.org';
    const imageUrl = post.thumbnail
      ? (post.thumbnail.startsWith('/') ? new URL(post.thumbnail, METADATA_BASE).toString() : post.thumbnail)
      : new URL('/og/site-preview.png', METADATA_BASE).toString();

    const description = post.ogDescription ?? post.summary ?? '';
    const rawTitle = post.title ?? 'Blog';
    const fullTitle = /tennismylife|tennis my life/i.test(rawTitle) ? rawTitle : `${rawTitle} | TennisMyLife`;
    const ogTitle = post.ogTitle ?? fullTitle;
    const ogType = (post.ogType as any) ?? 'article';
    const canonical = new URL(`/blog/${slug}`, METADATA_BASE).toString();

    return {
      title: { absolute: fullTitle },
      description,
      openGraph: {
        title: ogTitle,
        description,
        type: ogType,
        url: canonical,
        siteName: 'TennisMyLife',
        images: [{ url: imageUrl, width: 1200, height: 630, alt: post.title ?? ogTitle }],
      },
      twitter: { card: 'summary_large_image', site: '@TennisMyLife68', title: ogTitle, description, images: [imageUrl] },
      alternates: { canonical },
      robots: { index: true, follow: true },
    };
  } catch (e) {
    try { console.error('generateMetadata error for slug', params && (params.slug || params), e && ((e as any).stack || (e as any).message || e)); } catch (_) {}
    return { title: { absolute: 'Blog - TennisMyLife' } };
  }
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = await params;
  const post = await getPostBySlug(p.slug);
  if (!post) return notFound();

  const SITE = 'https://stats.tennismylife.org';
  const postUrl = `${SITE}/blog/${post.slug}`;
  const postImage = post.thumbnail
    ? (post.thumbnail.startsWith('/') ? `${SITE}${post.thumbnail}` : post.thumbnail)
    : `${SITE}/og/site-preview.png`;

  let extraStructuredData: string | null = null;
  if (post.structuredData) {
    try {
      const parsed = JSON.parse(post.structuredData);
      // Avoid emitting duplicate bare Article JSON-LD when we already build full Article schema below
      if (parsed && parsed['@type'] !== 'Article') {
        extraStructuredData = JSON.stringify(parsed);
      }
    } catch {
      // Ignore malformed frontmatter JSON-LD
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-6 sm:px-8">
      <article className="mx-auto">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-4xl font-bold text-white mb-3 text-left">{post.title}</h1>
        </div>
        {post.date && <div className="text-sm text-gray-400 mb-2">{post.date} — {post.author || 'TML Editorial'} — <span className="ml-2 font-medium">{post.readingTime?.minutes} min read</span></div>}
        {post.contentHtml ? (
          <div className="prose prose-lg prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: post.contentHtml }} />
        ) : post.mdxSource ? (
          <div style={{ marginTop: '0.5rem' }} className="prose prose-lg prose-invert max-w-none">
            {/* @ts-ignore */}
            <MDXClient source={post.mdxSource} />
          </div>
        ) : null}
      </article>

      {/* Dynamic Article + BreadcrumbList JSON-LD matching actual post metadata */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'Article',
                '@id': `${postUrl}#article`,
                headline: post.title,
                description: post.summary || '',
                image: postImage,
                ...(post.date ? { datePublished: post.date, dateModified: post.date } : {}),
                author: {
                  '@type': 'Organization',
                  name: post.author || 'TML Editorial',
                  url: SITE,
                },
                publisher: {
                  '@type': 'Organization',
                  name: 'TennisMyLife',
                  url: SITE,
                  logo: {
                    '@type': 'ImageObject',
                    url: `${SITE}/logo.png`,
                  },
                },
                mainEntityOfPage: {
                  '@type': 'WebPage',
                  '@id': postUrl,
                },
              },
              {
                '@type': 'BreadcrumbList',
                itemListElement: [
                  { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
                  { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog` },
                  { '@type': 'ListItem', position: 3, name: post.title, item: postUrl },
                ],
              },
            ],
          }),
        }}
      />

      {extraStructuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: extraStructuredData }}
        />
      )}
    </div>
  );
}
