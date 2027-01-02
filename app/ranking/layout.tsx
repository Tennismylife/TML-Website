import { tourMetadata } from "@/lib/tour-metadata";
import { getTour } from "@/lib/tour";
import type { Metadata } from 'next';
import React from 'react';

export async function generateMetadata(): Promise<Metadata> {
  const tour = await getTour();
  const description = tour === 'WTA'
    ? 'Latest WTA rankings, weekly point breakdowns and historical women\'s tennis ranking tables on TennisMyLife.'
    : 'Latest ATP rankings, weekly point breakdowns and historical men\'s tennis ranking tables on TennisMyLife.';
  return tourMetadata({
    title: { absolute: `${tour} Rankings - TennisMyLife` },
    description,
    openGraph: {
      title: `${tour} Rankings - TennisMyLife`,
      description,
      url: 'https://stats.tennismylife.org/ranking',
      type: 'website',
    },
    twitter: { card: 'summary_large_image', site: '@TennisMyLife68', title: `${tour} Rankings - TennisMyLife`, description },
    alternates: { canonical: 'https://stats.tennismylife.org/ranking' },
  });
}

export default function RankingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
