import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getTour } from "@/lib/tour";
import { tourUrl } from "@/lib/tour-path";
import { createSlug } from "@/lib/utils";
import SeasonClient, { type TourneyTile } from "./SeasonClient";

export const dynamic = "force-dynamic";

async function loadSeasonTournaments(yearNum: number): Promise<TourneyTile[]> {
  const matches = await prisma.match.findMany({
    where: {
      year: yearNum,
      NOT: { tourney_level: "D" },
    },
    select: {
      id: true,
      tourney_id: true,
      tourney_name: true,
      tourney_date: true,
      year: true,
      round: true,
      score: true,
      tourney_level: true,
      surface: true,
      draw_size: true,
      winner_name: true,
      loser_name: true,
      winner_ioc: true,
      loser_ioc: true,
    },
    orderBy: [{ tourney_date: "asc" }, { tourney_name: "asc" }],
  });

  type MatchRow = (typeof matches)[number];
  const tourneyMap = new Map<string, MatchRow[]>();
  for (const m of matches) {
    if (!m.tourney_name) continue;
    const key = `${m.tourney_name}__${m.year ?? "unknown"}`;
    if (!tourneyMap.has(key)) tourneyMap.set(key, []);
    tourneyMap.get(key)!.push(m);
  }

  const rawTourneys = Array.from(tourneyMap.entries()).map(([key, arr]) => {
    const rep = arr[0];
    const finalMatch = arr.find((m) => m.round === "F");
    const dateTsArr = arr
      .map((m) => (m.tourney_date ? new Date(m.tourney_date).getTime() : 0))
      .filter(Boolean);
    const startTs = dateTsArr.length
      ? Math.min(...dateTsArr)
      : rep.tourney_date
        ? new Date(rep.tourney_date).getTime()
        : 0;
    const startDate = startTs ? new Date(startTs).toISOString() : (rep.tourney_date ? new Date(rep.tourney_date).toISOString() : "");

    return {
      key,
      name: rep.tourney_name ?? "Unknown",
      date: startDate,
      year: rep.year ?? yearNum,
      surface: rep.surface ?? null,
      level: rep.tourney_level ?? undefined,
      matches: arr.length,
      hasFinal: Boolean(finalMatch),
      winner: finalMatch?.winner_name ?? "Unknown",
      loser: finalMatch?.loser_name ?? "Unknown",
      score: finalMatch?.score ?? "-",
      tourney_id: rep.tourney_id,
      extractedId: rep.tourney_id ? (String(rep.tourney_id).split("-").pop() ?? String(rep.tourney_id)) : "",
      winner_ioc: finalMatch?.winner_ioc ?? "",
      loser_ioc: finalMatch?.loser_ioc ?? "",
      draw_size: String(rep.draw_size ?? 0),
      slug: null as string | null,
    };
  });

  const numericIdsSet = new Set<number>();
  const slugCandidatesSet = new Set<string>();
  for (const t of rawTourneys) {
    if (t.tourney_id) {
      const parts = String(t.tourney_id).split("-");
      for (let i = parts.length - 1; i >= 0; i--) {
        const n = Number(parts[i]);
        if (parts[i] && Number.isFinite(n)) {
          numericIdsSet.add(n);
          break;
        }
      }
    }
    const cand = createSlug(t.name);
    if (cand) slugCandidatesSet.add(cand);
  }

  const whereOr: any[] = [];
  if (numericIdsSet.size) whereOr.push({ id: { in: Array.from(numericIdsSet) } });
  if (slugCandidatesSet.size) whereOr.push({ slug: { in: Array.from(slugCandidatesSet) } });

  let dbTournaments: Array<{ id: number; slug: string }> = [];
  if (whereOr.length) {
    try {
      dbTournaments = await prisma.tournament.findMany({
        where: { OR: whereOr },
        select: { id: true, slug: true },
      });
    } catch {
      dbTournaments = [];
    }
  }

  const slugMapById = new Map(dbTournaments.map((d) => [String(d.id), d.slug]));
  const slugSet = new Set(dbTournaments.map((d) => d.slug));

  for (const t of rawTourneys) {
    let found: string | null = null;
    if (t.tourney_id) {
      const parts = String(t.tourney_id).split("-");
      for (let i = parts.length - 1; i >= 0; i--) {
        const n = Number(parts[i]);
        if (parts[i] && Number.isFinite(n) && slugMapById.has(String(n))) {
          found = slugMapById.get(String(n)) ?? null;
          break;
        }
      }
    }
    if (!found) {
      const cand = createSlug(t.name);
      if (cand && slugSet.has(cand)) found = cand;
    }
    t.slug = found;
  }

  rawTourneys.sort((a, b) => {
    const ad = a.date ? new Date(a.date).getTime() : 0;
    const bd = b.date ? new Date(b.date).getTime() : 0;
    return ad !== bd ? ad - bd : a.name.localeCompare(b.name);
  });

  return rawTourneys;
}

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }): Promise<Metadata> {
  const { year } = await params;
  const tour = await getTour();
  const y = Number(year);
  if (!/^\d{4}$/.test(String(year)) || y < 1877 || y > 2035) {
    return {
      title: { absolute: "Season Not Found - TennisMyLife" },
      robots: { index: false, follow: false },
    };
  }

  const site = "https://stats.tennismylife.org";
  const canonical = tourUrl(`${site}/seasons/${year}`, tour);
  const title = `${year} ${tour} Season – Tournament Calendar, Champions & Results | TennisMyLife`;
  const description = `Complete ${year} ${tour} tennis season summary: full tournament calendar, finals scores, champions, surfaces and ${year} season records on TennisMyLife.`;
  const ogImage = `${site}/og/site-preview.png`;

  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      siteName: "TennisMyLife",
      url: canonical,
      title,
      description,
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      site: "@TennisMyLife68",
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function SeasonPage({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  const tour = await getTour();
  const y = Number(year);
  if (!/^\d{4}$/.test(String(year)) || y < 1877 || y > 2035) {
    notFound();
  }

  const tournaments = await loadSeasonTournaments(y);
  const maxAllowedEmptyYear = new Date().getUTCFullYear() + 1;
  if (tournaments.length === 0 && (y < 1968 || y > maxAllowedEmptyYear)) {
    notFound();
  }

  const site = "https://stats.tennismylife.org";
  const canonical = tourUrl(`${site}/seasons/${year}`, tour);
  const homeUrl = tour === "WTA" ? `${site}/wta` : site;
  const seasonsHubUrl = tourUrl(`${site}/seasons`, tour);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": canonical,
        name: `${year} ${tour} Tennis Season`,
        description: `Complete ${year} ${tour} tournament calendar, champions and match results.`,
        url: canonical,
        inLanguage: "en-US",
        isPartOf: { "@type": "WebSite", name: "TennisMyLife", url: site },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: homeUrl },
          { "@type": "ListItem", position: 2, name: "Seasons", item: seasonsHubUrl },
          { "@type": "ListItem", position: 3, name: `${year} ${tour} Season`, item: canonical },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SeasonClient year={String(year)} tour={tour} initialTournaments={tournaments} />
    </>
  );
}
