import React from "react";
import type { Metadata } from "next";
import { getTour } from "@/lib/tour";
import { tourUrl } from "@/lib/tour-path";
import SeasonRecordsPage from "../page";

const TAB_LABELS: Record<string, string> = {
  count: "Titles, Wins & Entries",
  rounds: "Rounds Reached",
  "ages-main": "Main Draw Ages",
  "ages-titles": "Champion Ages",
  "ages-youngest": "Youngest per Round",
  "ages-oldest": "Oldest per Round",
  "percentage-overall": "Overall Win Percentage",
  "percentage-rounds": "Win Percentage by Round",
  "rounds-on-entries": "Results per Appearance",
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string; tab: string }>;
}): Promise<Metadata> {
  const { year, tab } = await params;
  const tour = await getTour();
  const y = Number(year);
  if (!/^\d{4}$/.test(String(year)) || y < 1877 || y > 2035) {
    return {
      title: { absolute: "Season Records Not Found - TennisMyLife" },
      robots: { index: false, follow: false },
    };
  }
  const site = "https://stats.tennismylife.org";
  const cleanTab = String(tab || "count").toLowerCase();
  const tabLabel = TAB_LABELS[cleanTab] ?? cleanTab.replace(/-/g, " ");
  const canonical = tourUrl(`${site}/seasons/${year}/records/${cleanTab}`, tour);
  const title = `${year} ${tour} Season Records – ${tabLabel} | TennisMyLife`;
  const description = `${year} ${tour} tennis season records for ${tabLabel}: full statistical leaderboards on TennisMyLife.`;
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
      images: [{ url: `${site}/og/site-preview.png`, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      site: "@TennisMyLife68",
      title,
      description,
      images: [`${site}/og/site-preview.png`],
    },
  };
}

export default async function RecordsTabPage({ params }: { params: Promise<{ year: string; tab: string }> }) {
  const p = await params;
  return <SeasonRecordsPage params={Promise.resolve({ year: p.year })} />;
}
