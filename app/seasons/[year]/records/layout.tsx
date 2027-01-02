import React from "react";
import type { Metadata } from "next";
import { getTour } from "@/lib/tour";
import { tourUrl } from "@/lib/tour-path";

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }): Promise<Metadata> {
  const { year } = await params;
  const tour = await getTour();
  const y = Number(year);
  if (!/^\d{4}$/.test(String(year)) || y < 1877 || y > 2035) {
    return {
      title: { absolute: "Season Records Not Found - TennisMyLife" },
      robots: { index: false, follow: false },
    };
  }
  const site = "https://stats.tennismylife.org";
  const canonical = tourUrl(`${site}/seasons/${year}/records`, tour);
  const title = `${year} ${tour} Season Records & Leaderboards | TennisMyLife`;
  const description = `Explore ${year} ${tour} season records: most titles, match wins, win percentages, youngest & oldest champions and tournament round leaderboards on TennisMyLife.`;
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

export default function SeasonRecordsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
