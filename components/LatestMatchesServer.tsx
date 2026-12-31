import Link from 'next/link';
import { prismaForTour } from '@/lib/prisma';
import { getTour } from '@/lib/tour';
import { tourPath, type Tour } from '@/lib/tour-path';
import { getTourneyHref, getPlayerHref, formatDateISO, createH2HUrl } from '@/lib/utils';
import Flag from '@/components/Flag';

export default async function LatestMatchesServer({
  tour,
  title,
}: {
  tour?: Tour;
  title?: string;
} = {}) {
  const effectiveTour: Tour = tour ?? (await getTour());
  const db = prismaForTour(effectiveTour);
  const heading = title ?? (effectiveTour === 'WTA' ? 'Latest WTA Matches' : 'Latest ATP Matches');
  let matches: any[] = [];

  try {
    const raw = await db.match.findMany({
      orderBy: [{ tourney_date: 'desc' }, { match_num: 'desc' }, { id: 'desc' }],
      where: { score: { not: 'To play' }, tourney_date: { not: null } },
      take: 10,
      select: {
        id: true,
        tourney_name: true,
        tourney_date: true,
        round: true,
        winner_name: true,
        winner_ioc: true,
        loser_name: true,
        loser_ioc: true,
        winner_id: true,
        loser_id: true,
        tourney_id: true,
        tourney_level: true,
        team_event: true,
        year: true,
        score: true,
      },
    });

    const ids = Array.from(
      new Set(
        raw.flatMap((m) => [m.winner_id, m.loser_id])
          .filter((id): id is string => !!id)
          .map(String)
      )
    );
    let slugMap: Record<string, string | null> = {};
    try {
      if (ids.length > 0) {
        const players = await db.player.findMany({
          where: { id: { in: ids } },
          select: { id: true, slug: true },
        });
        slugMap = Object.fromEntries(players.map((p: any) => [String(p.id), p.slug ?? null]));
      }
    } catch {}

    // tourney slugs
    const tourneyIdParts = Array.from(
      new Set(
        raw.map((m) => {
          const s = String(m.tourney_id || '');
          return s.replace(/^\d{4}-/, '');
        }).filter(Boolean)
      )
    );
    let tourneyMap: Record<string, string | null> = {};
    try {
      if (tourneyIdParts.length > 0) {
        const tours = await db.tournament.findMany({
          where: { id: { in: tourneyIdParts.map((v) => Number(v)) } },
          select: { id: true, slug: true },
        });
        tourneyMap = Object.fromEntries(tours.map((t: any) => [String(t.id), t.slug ?? null]));
      }
    } catch {}

    matches = raw.map((m) => {
      const wSlug = m.winner_id ? (slugMap[String(m.winner_id)] ?? null) : null;
      const lSlug = m.loser_id ? (slugMap[String(m.loser_id)] ?? null) : null;
      const s = String(m.tourney_id || '');
      const idPart = s.replace(/^\d{4}-/, '');
      return {
        ...m,
        winner_slug: wSlug,
        loser_slug: lSlug,
        tourney_slug: idPart ? (tourneyMap[String(idPart)] ?? null) : null,
      };
    });
  } catch (err) {
    console.error('LatestMatchesServer error:', err);
  }

  return (
    <div className="w-full mb-8">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span style={{ color: effectiveTour === 'WTA' ? '#F4A7B9' : '#89CFF0' }}>📅</span>
          <h2 className="text-base font-semibold text-gray-100">{heading}</h2>
          <span
            style={
              effectiveTour === 'WTA'
                ? { backgroundColor: 'rgba(244, 167, 185, 0.2)', borderColor: 'rgba(244, 167, 185, 0.5)', color: '#F4A7B9' }
                : { backgroundColor: 'rgba(137, 207, 240, 0.2)', borderColor: 'rgba(137, 207, 240, 0.5)', color: '#89CFF0' }
            }
            className="rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
          >
            {effectiveTour}
          </span>
        </div>
        <span className="text-xs text-gray-400">Showing last 10 matches</span>
      </div>

      <div className="overflow-x-auto rounded border border-white/30 bg-gray-900 shadow">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr
              style={{
                background:
                  effectiveTour === 'WTA'
                    ? 'linear-gradient(90deg, #db2777 0%, #be185d 50%, #db2777 100%)'
                    : 'linear-gradient(90deg, #0284c7 0%, #0369a1 50%, #0284c7 100%)',
              }}
            >
              {['Date', 'Tournament', 'Round', 'H2H', 'Winner', 'Loser', 'Score'].map((h) => (
                <th
                  key={h}
                  style={{
                    color: '#FFFFFF',
                    WebkitTextFillColor: '#FFFFFF',
                    borderColor: 'rgba(255, 255, 255, 0.2)',
                  }}
                  className="latest-matches-th border px-3 py-1.5 text-center font-semibold"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matches.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-4 text-center text-sm text-gray-400">
                  No recent matches available
                </td>
              </tr>
            ) : (
              matches.map((m) => {
                const tourneyId = m.tourney_id ?? null;
                const wSlug = m.winner_slug as string | null;
                const lSlug = m.loser_slug as string | null;

                const h2hHref = (() => {
                  if (wSlug && lSlug) {
                    const [a, b] = wSlug <= lSlug ? [wSlug, lSlug] : [lSlug, wSlug];
                    return `/h2h/${a}-vs-${b}`;
                  }
                  if (m.winner_name && m.loser_name) return createH2HUrl(m.winner_name, m.loser_name);
                  const wId = m.winner_id ? String(m.winner_id) : null;
                  const lId = m.loser_id ? String(m.loser_id) : null;
                  if (wId && lId) {
                    const [a, b] = wId <= lId ? [wId, lId] : [lId, wId];
                    return `/h2h/${a}-vs-${b}`;
                  }
                  return null;
                })();

                return (
                  <tr key={m.id} className="hover:bg-gray-800 border-b border-white/10">
                    {/* Date */}
                    <td className="border border-white/10 px-3 py-1.5 text-center text-gray-200">
                      {m.tourney_date ? formatDateISO(m.tourney_date instanceof Date ? m.tourney_date.toISOString() : String(m.tourney_date)) : '-'}
                    </td>

                    {/* Tournament */}
                    <td className="border border-white/10 px-3 py-1.5 text-center text-gray-200">
                      {m.tourney_name ? (
                        tourneyId &&
                        !m.team_event &&
                        m.tourney_level !== 'D' &&
                        !/\b(fed\s+cup|bjk|billie\s+jean\s+king|davis\s+cup)\b/i.test(String(m.tourney_name)) ? (
                          <Link
                            prefetch={false}
                            href={(() => {
                              const base = tourPath(
                                m.tourney_slug
                                  ? getTourneyHref({ slug: m.tourney_slug, year: m.year })
                                  : getTourneyHref({ id: tourneyId, year: m.year }),
                                effectiveTour
                              );
                              if (effectiveTour === 'ATP') {
                                return `${base}${base.includes('?') ? '&' : '?'}tour=ATP`;
                              }
                              return base;
                            })()}
                            className="text-indigo-300 hover:underline"
                          >
                            {m.tourney_name}
                          </Link>
                        ) : m.tourney_name
                      ) : '-'}
                    </td>

                    {/* Round */}
                    <td className="border border-white/10 px-3 py-1.5 text-center text-gray-200">
                      {m.round || '-'}
                    </td>

                    {/* H2H */}
                    <td className="border border-white/10 px-3 py-1.5 text-center">
                      {h2hHref ? (
                        <Link
                          prefetch={false}
                          href={(() => {
                            const base = tourPath(h2hHref, effectiveTour);
                            if (effectiveTour === 'ATP') {
                              return `${base}${base.includes('?') ? '&' : '?'}tour=ATP`;
                            }
                            return base;
                          })()}
                          style={
                            effectiveTour === 'WTA'
                              ? {
                                  backgroundColor: 'rgba(244, 167, 185, 0.2)',
                                  borderColor: 'rgba(244, 167, 185, 0.5)',
                                  color: '#F4A7B9',
                                }
                              : {
                                  backgroundColor: 'rgba(137, 207, 240, 0.2)',
                                  borderColor: 'rgba(137, 207, 240, 0.5)',
                                  color: '#89CFF0',
                                }
                          }
                          className="inline-block rounded px-1.5 py-0.5 text-[11px] font-bold border transition-opacity hover:opacity-80 whitespace-nowrap"
                        >
                          H2H
                        </Link>
                      ) : (
                        <span className="text-gray-600">—</span>
                      )}
                    </td>

                    {/* Winner */}
                    <td className="border border-white/10 px-3 py-1.5 text-center text-gray-200">
                      <div className="flex items-center justify-center gap-2">
                        {m.winner_ioc && <Flag ioc={m.winner_ioc} className="w-4 h-3" />}
                        {m.winner_name ? (
                          <Link
                            prefetch={false}
                            href={getPlayerHref(wSlug ?? String(m.winner_id || m.winner_name))}
                            className="text-indigo-300 hover:underline"
                          >
                            {m.winner_name}
                          </Link>
                        ) : '-'}
                      </div>
                    </td>

                    {/* Loser */}
                    <td className="border border-white/10 px-3 py-1.5 text-center text-gray-200">
                      <div className="flex items-center justify-center gap-2">
                        {m.loser_ioc && <Flag ioc={m.loser_ioc} className="w-4 h-3" />}
                        {m.loser_name ? (
                          <Link
                            prefetch={false}
                            href={getPlayerHref(lSlug ?? String(m.loser_id || m.loser_name))}
                            className="text-indigo-300 hover:underline"
                          >
                            {m.loser_name}
                          </Link>
                        ) : '-'}
                      </div>
                    </td>

                    {/* Score */}
                    <td className="border border-white/10 px-3 py-1.5 text-center text-gray-200">
                      {m.score || '-'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
