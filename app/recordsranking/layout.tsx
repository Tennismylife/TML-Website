import type { Metadata } from 'next';
import React from 'react';
import { getTour } from '@/lib/tour';
import { tourUrl } from '@/lib/tour-path';

export async function generateMetadata(): Promise<Metadata> {
  const tour = await getTour();
  const title = `${tour} Ranking Records - TennisMyLife`;
  const description = `Historical ${tour} ranking records and all-time leaderboards on TennisMyLife.`;
  const url = tourUrl('https://stats.tennismylife.org/recordsranking', tour);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: 'website',
    },
  };
}

export default function RecordsRankingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
