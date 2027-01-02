import React from 'react';
import type { Metadata } from 'next';
import RecordsRankingLanding from './RecordsRankingLanding';
import RecordsRankingClient from './RecordsRankingClient';
import { getTour } from '@/lib/tour';
import { tourUrl } from '@/lib/tour-path';

const SITE = 'https://stats.tennismylife.org';
const OG_IMAGE = `${SITE}/og/site-preview.png`;

export async function generateMetadata(): Promise<Metadata> {
  const tour = await getTour();
  const canonical = tourUrl(`${SITE}/recordsranking`, tour);
  const title = `${tour} Ranking Records | TennisMyLife`;
  const description = `The complete index of ${tour} ranking all-time records: most weeks at No. 1, longest consecutive streaks, year-end finishes, youngest & oldest records, career timespans and points records.`;
  return {
    title: { absolute: title },
    description,
    keywords: [
      `${tour} ranking records`,
      'most weeks at world No 1',
      `${tour} all-time leaderboards`,
      'consecutive weeks at number 1',
      `year-end ${tour} ranking records`,
      `youngest ${tour} number 1`,
      `oldest ${tour} top 5`,
      `career timespan ${tour} ranking`,
      `most ${tour} ranking points`,
      'tennis records',
      'open era ranking records',
    ],
    alternates: { canonical },
    openGraph: {
      type: 'website',
      url: canonical,
      siteName: 'TennisMyLife',
      title: `${tour} Ranking Records | All-Time Leaderboards`,
      description,
      images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: `${tour} Ranking Records – All-Time Leaderboards` }],
    },
    twitter: {
      card: 'summary_large_image',
      site: '@TennisMyLife68',
      creator: '@TennisMyLife68',
      title: `${tour} Ranking Records | All-Time Leaderboards`,
      description,
      images: [OG_IMAGE],
    },
    robots: { index: true, follow: true, 'max-snippet': -1, 'max-image-preview': 'large', 'max-video-preview': -1 },
  };
}

export default async function RecordsRankingPage() {
  const tour = await getTour();
  const canonical = tourUrl(`${SITE}/recordsranking`, tour);
  const homeUrl = tour === 'WTA' ? `${SITE}/wta` : SITE;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': canonical,
        name: `${tour} Ranking Records — All-Time Leaderboards`,
        description: `Complete index of ${tour} ranking all-time records including most weeks at No. 1, consecutive streaks, year-end finishes, youngest & oldest records, career timespans and points records.`,
        url: canonical,
        inLanguage: 'en-US',
        isPartOf: { '@type': 'WebSite', name: 'TennisMyLife', url: SITE },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: homeUrl },
          { '@type': 'ListItem', position: 2, name: `${tour} Ranking Records`, item: canonical },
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
      <RecordsRankingLanding
        tabBar={<RecordsRankingClient currentTabSeg={null} currentSubSeg={null} />}
      />
    </>
  );
}


