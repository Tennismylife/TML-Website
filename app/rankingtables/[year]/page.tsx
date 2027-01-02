import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import RankingTablesPage from '../page';

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }): Promise<Metadata> {
  const { year } = await params;
  if (!/^\d{4}$/.test(String(year))) {
    return { title: 'Ranking Tables', robots: { index: false, follow: false } };
  }
  const canonical = `https://stats.tennismylife.org/rankingtables/${year}`;
  const title = `${year} ATP Historical Ranking Table - TennisMyLife`;
  const description = `Explore the ${year} ATP historical ranking system, point allocation table and tournament category breakdown on TennisMyLife.`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      site: '@TennisMyLife68',
      title,
      description,
    },
  };
}

export default async function Page({ params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  const y = Number(year);
  if (!/^\d{4}$/.test(String(year)) || y < 1968 || y > 2035) {
    notFound();
  }
  return <RankingTablesPage />;
}
