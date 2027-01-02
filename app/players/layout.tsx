import { tourMetadata } from "@/lib/tour-metadata";
import type { Metadata } from 'next';
import React from 'react';

const metadata: Metadata = {
  title: { absolute: 'Players - TennisMyLife' },
  description: 'Browse player profiles, stats and head-to-heads.',
  openGraph: {
    title: 'Players - TennisMyLife',
    description: 'Browse player profiles, stats and head-to-heads.',
    url: '/players',
    type: 'website',
  },
  alternates: { canonical: '/players' },
};

export async function generateMetadata() {
  return tourMetadata(metadata);
}

export default function PlayersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
