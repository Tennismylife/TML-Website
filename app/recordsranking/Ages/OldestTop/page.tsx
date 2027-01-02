import { tourMetadata } from "@/lib/tour-metadata";
import { prisma } from "@/lib/prisma";
import { Prisma } from '@prisma/client';
import ServerPagination from '@/components/ServerPagination';
import Flag from '@/components/Flag';
import Link from '@/components/TourLink';
import DropdownNavSelect from '../../../../components/DropdownNavSelect';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export async function generateMetadata({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const sp = Object.assign({}, await Promise.resolve(searchParams ?? {})) as Record<string, string | string[]>;
  const top = Number((Array.isArray(sp.top) ? sp.top[0] : sp.top) ?? (Array.isArray(sp.rank) ? sp.rank[0] : sp.rank) ?? 100);
  const page = Number((sp.page as string) ?? '1');
  const SITE = 'https://stats.tennismylife.org';
  const OG_IMAGE = `${SITE}/og/site-preview.png`;
  const title = `Oldest Players Ever in ATP Top ${top} – All-Time Records`;
  const description = `Who are the oldest players to enter the ATP Top ${top}? All-time historical list ordered by age.`;
  const canonical = `${SITE}/recordsranking/ages/oldestattop/${top}`;
  return tourMetadata({
    title,
    description,
    keywords: [`oldest ATP Top ${top}`, 'oldest tennis player ranking', 'ATP records by age', 'ATP history', 'tennis records'],
    alternates: { canonical },
    openGraph: { type: 'website', url: canonical, siteName: 'TennisMyLife', title, description, images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: title }] },
    twitter: { card: 'summary_large_image', site: '@TennisMyLife68', creator: '@TennisMyLife68', title, description, images: [OG_IMAGE] },
    robots: page > 1 ? { index: false, follow: true } : { index: true, follow: true, 'max-snippet': -1, 'max-image-preview': 'large', 'max-video-preview': -1 },
    authors: [{ name: 'TennisMyLife' }],
  });
}

interface OldestTopItem {
  id: string;
  name: string;
  ioc?: string | null;
  ageDays: number;
  ageLabel: string; // "37y 2m 14d"
  date: string;     // "YYYY-MM-DD"
  slug?: string | null;
}

function diffYMD(birth: Date, ref: Date) {
  let y = ref.getUTCFullYear() - birth.getUTCFullYear();
  let m = ref.getUTCMonth() - birth.getUTCMonth();
  let d = ref.getUTCDate() - birth.getUTCDate();
  if (d < 0) {
    const prevMonth = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), 0));
    d += prevMonth.getUTCDate();
    m -= 1;
  }
  if (m < 0) {
    m += 12;
    y -= 1;
  }
  return { y, m, d };
}

export default async function OldestAtTopX({ searchParams }: { searchParams?: Promise<Record<string, string | string[]>> }) {
  const sp = await Promise.resolve(searchParams ?? {}) as Record<string, string | string[]>;
  const top = Number((sp.top as string) ?? (sp.rank as string) ?? 100);
  // compute oldest players among the specified Top‑X set
  const effectiveTop = top;
  const limit = 100;
  let rowsData: any[];
  let fromMV = false;
  const clientAny = prisma as any;
  if (effectiveTop === 100 && clientAny.mv_ages_oldesttop_100) {
    rowsData = await clientAny.mv_ages_oldesttop_100.findMany({
      orderBy: { age_days: 'desc' },
      take: limit,
    });
    fromMV = true;
  } else if (effectiveTop === 50 && clientAny.mv_ages_oldesttop_50) {
    rowsData = await clientAny.mv_ages_oldesttop_50.findMany({
      orderBy: { age_days: 'desc' },
      take: limit,
    });
    fromMV = true;
  } else {
    type OldestGroupedRow = {
      player_id: string;
      atpname: string | null;
      ioc: string | null;
      birthdate: Date;
      last_date: Date;
    };
    const grouped = await prisma.$queryRaw<OldestGroupedRow[]>(Prisma.sql`
      SELECT
        r."playerId" AS player_id,
        p.atpname,
        p.ioc,
        p.birthdate,
        MAX(rd.date) AS last_date
      FROM "Ranking" r
      JOIN "RankingDate" rd ON rd.id = r."rankingDateId"
      JOIN "Player" p ON p.id = r."playerId"
      WHERE r.rank <= ${top}
        AND p.birthdate IS NOT NULL
        AND rd.date >= p.birthdate
      GROUP BY r."playerId", p.atpname, p.ioc, p.birthdate
      ORDER BY (MAX(rd.date) - p.birthdate) DESC, p.atpname ASC
      LIMIT ${limit}
    `);
    rowsData = grouped.map(r => ({
      playerId: r.player_id,
      player: { atpname: r.atpname, ioc: r.ioc, birthdate: r.birthdate },
      rankingDate: { date: r.last_date },
    }));
  }

  let data: OldestTopItem[];

  if (fromMV) {
    // MV rows are flat: { player_id, rank, atpname, ioc, birthdate, date, age_days }
    data = rowsData.map((r: any) => {
      const birth = r.birthdate instanceof Date ? r.birthdate : new Date(r.birthdate);
      const ref   = r.date     instanceof Date ? r.date     : new Date(r.date);
      const { y, m, d } = diffYMD(birth, ref);
      return {
        id:       String(r.player_id),
        name:     r.atpname ?? '',
        ioc:      r.ioc ?? null,
        ageDays:  Number(r.age_days),
        ageLabel: `${y}y ${m}m ${d}d`,
        date:     ref.toISOString().slice(0, 10),
      };
    }).slice(0, limit);
  } else {
    const bestByPlayer = new Map<string, { name: string; ioc: string | null; date: Date; birth: Date; ageDays: number }>();
    for (const r of rowsData) {
      if (!r.player || r.playerId == null) continue;
      const id = String(r.playerId);
      const birth = r.player.birthdate;
      if (!birth) continue;
      const date = r.rankingDate.date;
      if (date < birth) continue;
      const ageDays = Math.floor((date.getTime() - birth.getTime()) / (1000 * 60 * 60 * 24));
      const prev = bestByPlayer.get(id);
      if (!prev || ageDays > prev.ageDays || (ageDays === prev.ageDays && date > prev.date)) {
        bestByPlayer.set(id, { name: r.player.atpname ?? '', ioc: r.player.ioc, date, birth, ageDays });
      }
    }
    data = Array.from(bestByPlayer.entries()).map(([id, v]) => { const { y,m,d } = diffYMD(v.birth, v.date); return { id, name: v.name, ioc: v.ioc, ageDays: v.ageDays, ageLabel: `${y}y ${m}m ${d}d`, date: v.date.toISOString().slice(0,10) }; }).sort((a,b) => b.ageDays - a.ageDays || a.name.localeCompare(b.name,'en',{sensitivity:'base'})).slice(0,limit);
  }

  const over35Top = data.filter(r => r.ageDays >= 35 * 365).length;

  const perPage = 20;
  const page = Number((sp.page as string) ?? '1');
  if (!Number.isInteger(page) || page < 1) notFound();
  const totalPages = Math.ceil(data.length / perPage);
  if (data.length > 0 && page > totalPages) notFound();
  const start = (page - 1) * perPage;
  const paginatedRows = data.slice(start, start + perPage);

  // Lookup slugs for rendered rows
  const slugMap = new Map<string, string | null>();
  const idsForSlug = paginatedRows.map(r => r.id).filter(Boolean);
  if (idsForSlug.length > 0) {
    const slugRows = await prisma.player.findMany({ where: { id: { in: idsForSlug } }, select: { id: true, slug: true } });
    slugRows.forEach(r => slugMap.set(r.id, r.slug));
  }

  const renderTable = (list: OldestTopItem[], startIndex = 0) => (
    <div className="overflow-x-auto rounded border border-white/30 bg-gray-900 shadow">
      <table className="min-w-full border-collapse">
        <caption className="py-2 text-sm font-semibold text-gray-400 uppercase tracking-wide">Record leaderboard</caption>
        <thead>
          <tr className="bg-black"><th className="border border-white/30 px-4 py-2 text-center text-lg text-gray-200">Top</th><th className="border border-white/30 px-4 py-2 text-center text-lg text-gray-200">Player</th><th className="border border-white/30 px-4 py-2 text-center text-lg text-gray-200">Age at Top {top}</th><th className="border border-white/30 px-4 py-2 text-center text-lg text-gray-200">Date</th></tr>
        </thead>
        <tbody>
          {list.map((r, idx) => (
            <tr key={`${r.id}-${r.date}`} className="hover:bg-gray-800 border-b border-white/10"><td className="border border-white/10 px-4 py-2 text-center text-lg text-gray-200">{startIndex + idx + 1}</td><td className="border border-white/10 px-4 py-2 text-center text-lg text-gray-200"><div className="flex items-center justify-center gap-2">{r.ioc && <Flag ioc={r.ioc} className="w-4 h-3" />}{(r.slug ?? slugMap.get(r.id)) ? <Link href={`/players/${r.slug ?? slugMap.get(r.id)}/ranking`} className="hover:underline">{r.name}</Link> : <span>{r.name}</span>}</div></td><td className="border border-white/10 px-4 py-2 text-center text-lg text-indigo-300">{r.ageLabel}</td><td className="border border-white/10 px-4 py-2 text-center text-gray-300">{r.date}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="mb-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
        '@context': 'https://schema.org', '@type': 'ItemList',
        'url': `https://stats.tennismylife.org/recordsranking/ages/oldestattop/${top}`,
        'inLanguage': 'en-US',
        'isPartOf': { '@type': 'WebSite', 'name': 'TennisMyLife', 'url': 'https://stats.tennismylife.org' },
        'dateModified': new Date().toISOString(),
        'name': `Oldest Players in ATP Top ${top} – All-Time`,
        'description': `Oldest ATP Top ${top} entries by age on last appearance in the Top ${top}.`,
        'numberOfItems': Math.min(data.length, 10),
        'itemListElement': data.slice(0, 10).map((r, idx) => ({
          '@type': 'ListItem', 'position': idx + 1,
          'item': { '@type': 'Person', 'name': r.name, ...(r.slug ? { 'url': `https://stats.tennismylife.org/players/${r.slug}/ranking` } : {}), 'additionalProperty': [
            { '@type': 'PropertyValue', 'name': 'Age', 'value': r.ageLabel },
            { '@type': 'PropertyValue', 'name': 'Date', 'value': r.date },
          ]},
        })),
      }) }} />
      <div className="flex items-center gap-4 mb-4">
        <label className="text-gray-200 font-medium">Top:</label>
        <DropdownNavSelect name="top" value={String(top)} options={[2,3,4,5,6,7,8,9,10,20,30,50,100].map(n=>({ value: String(n), label: `Top ${n}`}))} pathMode />
      </div>

      {page === 1 && data.length > 0 && (
        <div className="mb-6 px-5 py-4 rounded-xl bg-gray-800/50 border border-white/10 text-gray-400 text-sm leading-relaxed max-w-3xl mx-auto">
          The oldest player ever to enter the ATP Top{' '}<span className="text-white font-medium">{top}</span> is{' '}
          <span className="text-indigo-300 font-medium">{data[0].name}</span>, who entered it at the age of{' '}
          <span className="text-white font-medium">{data[0].ageLabel}</span> on{' '}
          <span className="text-white font-medium">{data[0].date}</span>.
          {data.length > 1 && (
            <> The second oldest is <span className="text-indigo-300 font-medium">{data[1].name}</span>{' '}
            (<span className="text-white font-medium">{data[1].ageLabel}</span>).</>
          )}
          {data.length > 2 && (
            <> Third is <span className="text-indigo-300 font-medium">{data[2].name}</span>{' '}
            (<span className="text-white font-medium">{data[2].ageLabel}</span>).</>
          )}
          {over35Top > 0 && (
            <>{' '}<span className="text-white font-medium">{over35Top}</span> players in this all-time list entered the Top{' '}
            <span className="text-white font-medium">{top}</span> at age 35 or older.</>
          )}
        </div>
      )}

      {paginatedRows.length > 0 ? renderTable(paginatedRows, start) : (<div className="text-gray-400 py-4 text-center">No data available.</div>)}

      {totalPages > 1 && (
        <ServerPagination page={page} totalPages={totalPages} getHref={(p) => (sp as any)._numericInPath === '1' ? `?page=${p}` : `?top=${top}&page=${p}`} />
      )}
    </section>
  );
}
