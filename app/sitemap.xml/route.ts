import fs from 'fs';
import path from 'path';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

type SitemapEntry = { loc: string; lastmod?: string };

function extractSitemapEntries(xmlPath: string): SitemapEntry[] {
  if (!fs.existsSync(xmlPath)) return [];
  const raw = fs.readFileSync(xmlPath, 'utf8');
  const blocks = raw.match(/<sitemap>[\s\S]*?<\/sitemap>/gi) || [];
  const entries: SitemapEntry[] = [];
  for (const b of blocks) {
    const locMatch = b.match(/<loc>\s*([^<\s]+)\s*<\/loc>/i);
    if (!locMatch) continue;
    const loc = locMatch[1].trim();
    if (!loc) continue;
    const lmMatch = b.match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i);
    entries.push({ loc, lastmod: lmMatch ? lmMatch[1].trim() : undefined });
  }
  return entries;
}

export async function GET() {
  try {
    const sitemapsDir = path.join(process.cwd(), 'public', 'sitemaps');
    const seen = new Set<string>();
    const entries: SitemapEntry[] = [];

    for (const file of ['sitemap_index.xml', 'sitemap-wta-index.xml']) {
      for (const entry of extractSitemapEntries(path.join(sitemapsDir, file))) {
        if (seen.has(entry.loc)) continue;
        seen.add(entry.loc);
        entries.push(entry);
      }
    }

    const body = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...entries.map((e) =>
        e.lastmod
          ? `  <sitemap>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n  </sitemap>`
          : `  <sitemap>\n    <loc>${e.loc}</loc>\n  </sitemap>`
      ),
      '</sitemapindex>',
    ].join('\n');

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=0, s-maxage=3600',
      },
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'Server error';
    console.error('Failed to serve sitemap index:', e);
    return new NextResponse(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
