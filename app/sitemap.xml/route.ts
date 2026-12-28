import fs from 'fs';
import path from 'path';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function extractLocs(xmlPath: string): string[] {
  if (!fs.existsSync(xmlPath)) return [];
  const raw = fs.readFileSync(xmlPath, 'utf8');
  const matches = raw.match(/<loc>\s*([^<\s]+)\s*<\/loc>/gi) || [];
  return matches
    .map((m) => m.replace(/<\/?loc>/gi, '').trim())
    .filter(Boolean);
}

export async function GET() {
  try {
    const sitemapsDir = path.join(process.cwd(), 'public', 'sitemaps');
    const seen = new Set<string>();
    const locs: string[] = [];

    for (const file of ['sitemap_index.xml', 'sitemap-wta-index.xml']) {
      for (const loc of extractLocs(path.join(sitemapsDir, file))) {
        if (seen.has(loc)) continue;
        seen.add(loc);
        locs.push(loc);
      }
    }

    const body = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...locs.map((loc) => `  <sitemap>\n    <loc>${loc}</loc>\n  </sitemap>`),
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
