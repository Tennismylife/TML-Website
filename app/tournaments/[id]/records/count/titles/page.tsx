import { tourMetadata } from "@/lib/tour-metadata";

// app/tournaments/[id]/records/count/titles/page.tsx
import React from 'react';
import Link from '@/components/TourLink';
import ViewRecordsCTA from '../../ViewRecordsCTA';
import CountFull from '../_components/CountFull';
import TournamentHeader from '../../../TournamentHeader';
import { getTournamentName, getTournamentSlug, shouldIndexRecords } from '@/lib/getTournamentName';
import { getTour } from '@/lib/tour';
import { getCountSection } from '@/lib/records/count';
import Script from 'next/script';
import { prisma } from '@/lib/prisma';
import { resolveCanonicalTourneyId } from '@/lib/tournament';
import RecordsWebPageJsonLd from '../../RecordsWebPageJsonLd';
import RecordsBreadcrumb from '../../RecordsBreadcrumb';

export const dynamic = 'force-dynamic';

type PageParams = { params: Promise<{ id: string }> };

// ---------- METADATA ----------
export async function generateMetadata({ params }: PageParams) {
  const { id } = await params;
  const tour = await getTour();
  const isWta = tour === 'WTA';
  const singles = isWta ? "women's singles" : "men's singles";
  const tournamentName = await getTournamentName(id);

  const title = `Most ${tour} Titles at ${tournamentName} | Tennis Records`;
  const description = `${tour} ${singles} record: most ${tournamentName} titles in the Open Era. Interactive table with counts and years won.`;
  const site = process.env.SITE_URL?.replace(/\/+$/, '') || 'https://stats.tennismylife.org';

  // Resolve canonical tournament slug (prefer slug for URLs) and fetch category for robots
  let canonicalSlug = String(id);
  let tournamentCategory: any = null;
  let tournamentYears: any = null;
  if (/^\d+$/.test(String(id))) {
    const canonicalId = await resolveCanonicalTourneyId(String(id));
    if (canonicalId) {
      const t = await prisma.tournament.findUnique({ where: { id: parseInt(canonicalId, 10) }, select: { slug: true, category: true, years: true } });
      canonicalSlug = t?.slug ?? canonicalId;
      tournamentCategory = t?.category;
      tournamentYears = t?.years ?? null;
    }
  } else {
    const t = await prisma.tournament.findUnique({ where: { slug: String(id) }, select: { slug: true, category: true, years: true } });
    canonicalSlug = t?.slug ?? String(id);
    tournamentCategory = t?.category;
    tournamentYears = t?.years ?? null;
  }

  const ogUrl = `${site}/tournaments/${canonicalSlug}/records/count/titles`;
  const ogImage = `${site}/og/site-preview.png`;

  // FAQ JSON-LD for SEO (server-side as well as client-side via Script)
  const faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      { '@type': 'Question', name: "What does 'Most Titles' show?", acceptedAnswer: { '@type': 'Answer', text: `It lists ${tour} ${singles} players with the highest number of ${tournamentName} titles in the Open Era, based on official results recorded in our database.` } },
      { '@type': 'Question', name: 'How are ties handled in the ranking?', acceptedAnswer: { '@type': 'Answer', text: 'Players with the same number of titles are shown with equal rank. Secondary ordering is alphabetical unless you apply a different sort on the table.' } },
      { '@type': 'Question', name: 'What data is included or excluded?', acceptedAnswer: { '@type': 'Answer', text: `Included: ${tournamentName} ${singles} (Open Era). Excluded: ${isWta ? "men's" : "women's"} events, doubles, mixed doubles, juniors, qualifying and exhibitions.` } },
      { '@type': 'Question', name: 'What is the time coverage of the data?', acceptedAnswer: { '@type': 'Answer', text: 'The page covers the Open Era. Historical editions outside the Open Era may be presented separately.' } },
      { '@type': 'Question', name: 'How often is this data updated?', acceptedAnswer: { '@type': 'Answer', text: 'Data is updated automatically when new official results are imported into the dataset. During the tournament, updates may occur daily.' } },
      { '@type': 'Question', name: 'Can I link directly to this page?', acceptedAnswer: { '@type': 'Answer', text: 'Yes. This page has a canonical URL and supports social previews for sharing.' } },
    ],
  };

  return tourMetadata({
    title,
    description,
    openGraph: {
      title,
      description,
      url: ogUrl,
      siteName: 'TennisMyLife',
      images: [{ url: ogImage, alt: `${tournamentName} - Most Titles`, width: 1200, height: 630, type: 'image/png' }],
      type: 'website'
    },
    twitter: { card: 'summary_large_image', title, description, images: [ogImage] },
    alternates: { canonical: ogUrl },
    robots: {
      index: shouldIndexRecords(tournamentCategory, tournamentYears),
      follow: true,
      maxSnippet: -1,
      maxImagePreview: 'large',
      maxVideoPreview: -1,
    },
    other: {
      'script[data-schema="faq"][type="application/ld+json"]': JSON.stringify(faq),
    },
  });
}

// ---------- PAGE ----------
export default async function TitlesPage({ params }: PageParams) {
  const { id } = await params;
  const tournamentName = await getTournamentName(id);
  const slugId = await getTournamentSlug(id).catch(() => id);

  const list = await getCountSection(id, 'titles');
  const site = process.env.SITE_URL?.replace(/\/+$/, '') || 'https://stats.tennismylife.org';
  const canonical = `${site}/tournaments/${slugId}/records/count/titles`;
  const pageDescription = `ATP Singles record: most ${tournamentName} titles in the Open Era. Interactive table with counts and years won.`;

  // FAQ JSON-LD (iniezione corretta come <script type="application/ld+json">)
  const faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: "What does 'Most Titles' show?",
        acceptedAnswer: {
          '@type': 'Answer',
          text: `It lists ATP Singles players with the highest number of ${tournamentName} titles in the Open Era, based on official results recorded in our database.`,
        },
      },
      {
        '@type': 'Question',
        name: 'How are ties handled in the ranking?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Players with the same number of titles are shown with equal rank. Secondary ordering is alphabetical unless you apply a different sort on the table.',
        },
      },
      {
        '@type': 'Question',
        name: 'What data is included or excluded?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Included: ${tournamentName} Singles (Open Era). Excluded: women's events, doubles, mixed doubles, juniors, qualifying and exhibitions.`,
        },
      },
      {
        '@type': 'Question',
        name: 'What is the time coverage of the data?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'The page covers the Open Era. Historical editions outside the Open Era may be presented separately.',
        },
      },
      {
        '@type': 'Question',
        name: 'How often is this data updated?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Data is updated automatically when new official results are imported into the dataset. During the tournament, updates may occur daily.',
        },
      },
      {
        '@type': 'Question',
        name: 'Can I link directly to this page?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Yes. This page has a canonical URL and supports social previews for sharing.',
        },
      },
    ],
  };

  return (
    <div className="w-full mx-auto text-white relative">
      <ViewRecordsCTA id={id} className="gap-4 px-6 py-3 text-base md:text-lg rounded-full" />
      <RecordsWebPageJsonLd
        pageTitle={`Most Titles at ${tournamentName} | Tennis Records`}
        pageDescription={pageDescription}
        canonical={canonical}
        keywords={`${tournamentName}, most titles, tennis records, open era, Singles`}
      />
      {/* JSON-LD FAQ injection */}
      <Script
        id="faq-jsonld"
        type="application/ld+json"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faq) }}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: `${site}/` }, { '@type': 'ListItem', position: 2, name: 'Tournaments', item: `${site}/tournaments` }, { '@type': 'ListItem', position: 3, name: tournamentName, item: `${site}/tournaments/${slugId}` }, { '@type': 'ListItem', position: 4, name: 'Records', item: `${site}/tournaments/${slugId}/records` }, { '@type': 'ListItem', position: 5, name: 'Most Titles', item: canonical }] }) }} />

      <div className="mb-6">
        <TournamentHeader id={Number(id)} />
      </div>

      <main>
        <RecordsBreadcrumb slugId={slugId} tournamentName={tournamentName} crumbs={[{ label: 'Titles' }]} />
        <h1 className="text-3xl font-extrabold mb-4 text-center mx-0">{`Most Titles at ${tournamentName}`}</h1>
        <CountFull id={id} section="titles" list={list} tourneyName={tournamentName} />
      </main>
    </div>
  );
}
