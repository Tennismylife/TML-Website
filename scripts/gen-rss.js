#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const BLOG_DIR = path.join(process.cwd(), 'content', 'blog');

function parseFrontmatter(content) {
  if (!content.startsWith('---')) return { meta: {}, body: content };
  const end = content.indexOf('\n---', 3);
  if (end === -1) return { meta: {}, body: content };
  const fm = content.slice(3, end).trim();
  const body = content.slice(end + 4).trim();
  const meta = {};
  const lines = fm.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([\w-]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim();
    const val = m[2].trim();
    if (val === '|') {
      const block = [];
      i++;
      while (i < lines.length && (/^\s/.test(lines[i]) || lines[i].trim() === '')) {
        block.push(lines[i].replace(/^\s{1,4}/, ''));
        i++;
      }
      i--;
      meta[key] = block.join('\n');
      continue;
    }
    meta[key] = val.replace(/^"|"$/g, '');
  }
  return { meta, body };
}

function escapeXml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function cleanMdxToFeedHtml(mdx) {
  if (!mdx) return '';
  let s = mdx
    // Strip ES module imports/exports
    .replace(/^\s*(?:import|export)\s+.*$/gm, '')
    // Strip JSX <style>{`...`}</style> blocks
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    // Convert MDX Callout tags to blockquotes
    .replace(/<Callout[^>]*>/gi, '<blockquote>')
    .replace(/<\/Callout>/gi, '</blockquote>')
    // Normalize JSX attributes to standard HTML
    .replace(/\bclassName=/g, 'class=')
    .replace(/\bsrcSet=/g, 'srcset=');

  const lines = s.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || l === '---') continue;
    // Markdown pipe tables -> HTML table
    if (l.startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
      const headers = l.split('|').slice(1, -1).map(c => c.trim());
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(lines[i].trim().split('|').slice(1, -1).map(c => c.trim()));
        i++;
      }
      i--;
      out.push('<table><thead><tr>' + headers.map(h => `<th>${h}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map(r => '<tr>' + r.map(c => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
      continue;
    }
    if (l.startsWith('### ')) { out.push(`<h3>${l.slice(4)}</h3>`); continue; }
    if (l.startsWith('## ')) { out.push(`<h2>${l.slice(3)}</h2>`); continue; }
    if (l.startsWith('# ')) { out.push(`<h1>${l.slice(2)}</h1>`); continue; }
    if (l.startsWith('<')) {
      out.push(l);
      continue;
    }
    const inline = l
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>');
    out.push(`<p>${inline}</p>`);
  }
  return out.join('\n');
}

async function build() {
  let files = [];
  try {
    files = fs.readdirSync(BLOG_DIR).filter(f => f.endsWith('.md') || f.endsWith('.mdx'));
  } catch {
    files = [];
  }
  const siteUrl = process.env.NEXT_PUBLIC_SITE_ORIGIN || 'https://stats.tennismylife.org';
  const items = [];
  for (const file of files) {
    const slug = file.replace(/\.(md|mdx)$/, '');
    const raw = fs.readFileSync(path.join(BLOG_DIR, file), 'utf8');
    const { meta, body } = parseFrontmatter(raw);
    const url = `${siteUrl}/blog/${encodeURIComponent(slug)}`;
    const title = escapeXml(meta.title || slug);
    const pubDate = meta.date ? new Date(meta.date).toUTCString() : new Date().toUTCString();
    const description = escapeXml(meta.summary || '');
    const contentHtml = cleanMdxToFeedHtml(body);
    items.push(
      `  <item>\n` +
      `    <title>${title}</title>\n` +
      `    <link>${url}</link>\n` +
      `    <guid isPermaLink="true">${url}</guid>\n` +
      `    <pubDate>${pubDate}</pubDate>\n` +
      `    <description>${description}</description>\n` +
      `    <content:encoded><![CDATA[${contentHtml}]]></content:encoded>\n` +
      `  </item>`
    );
  }

  const rss =
    `<?xml version="1.0" encoding="UTF-8" ?>\n` +
    `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">\n` +
    `<channel>\n` +
    `  <title>Tennis My Life — Blog</title>\n` +
    `  <link>${siteUrl}/blog</link>\n` +
    `  <description>Articles and commentary on tennis statistics.</description>\n` +
    `  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>\n` +
    `${items.join('\n')}\n` +
    `</channel>\n` +
    `</rss>\n`;

  const outPath = path.join(process.cwd(), 'public', 'feed.xml');
  fs.writeFileSync(outPath, rss, 'utf8');
  console.log('feed.xml written to', outPath);
}

build().catch(err => { console.error(err); process.exit(1); });
