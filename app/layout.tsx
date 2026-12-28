import type { Metadata } from 'next'
import './globals.css'
import { ReactNode } from 'react'
import Header from '../components/Header'
import GAListener from './analytics/GAListener' // importa il listener
import TrackPageClient from './TrackPageClient' // client-side visit tracking (fires on route changes)
import MatomoClient from '../components/MatomoClient' // client-side Matomo tracker (migrated from pages/_app.tsx) 
import { Montserrat } from 'next/font/google'
import { getTour } from '@/lib/tour'
import { TourProvider } from '@/components/TourLink'

const montserrat = Montserrat({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-montserrat',
  preload: true,
  fallback: ['system-ui', 'sans-serif']
})


const siteDescription = 'TML aggregates tennis matches, rankings, player profiles and records.'

// Resolve metadataBase to a canonical origin for Open Graph/Twitter images
// Prefer explicit env var; fallback to production origin to ensure no localhost is used in metadata.
const METADATA_BASE = process.env.NEXT_PUBLIC_SITE_ORIGIN ?? 'https://stats.tennismylife.org';
const METADATA_BASE_URL = new URL(METADATA_BASE);

export const metadata: Metadata = {
  metadataBase: METADATA_BASE_URL,
  title: {
    default: 'Tennis Rankings, Matches & Records - TennisMyLife',
    template: '%s - TennisMyLife',
  },
  description: 'Tennis data, rankings, stats and records.',
  openGraph: {
    siteName: 'TennisMyLife',
  },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const tour = await getTour()

  return (
    <html lang="en" className={montserrat.variable} data-tour={tour.toLowerCase()}>
      <head>
        {/* Favicon: provide canonical root favicon.ico and handy fallbacks for other platforms */}
        <link rel="icon" href="/favicon.ico" />
        <link rel="shortcut icon" href="/favicon.ico" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/site.webmanifest" />
        <link rel="alternate" type="application/rss+xml" title="Tennis My Life Blog" href="/feed.xml" />
        <meta name="theme-color" content={tour === 'WTA' ? '#211722' : '#0f172a'} />

        {/* Preconnects for third-party origins (do this early but sparingly) */}
        <link rel="preconnect" href="https://www.googletagmanager.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://www.google-analytics.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://fonts.googleapis.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />

        {/* DNS prefetch for additional performance */}
        <link rel="dns-prefetch" href="//fonts.googleapis.com" />
        <link rel="dns-prefetch" href="//fonts.gstatic.com" />

        {/* Preload manually removed: asset is automatically preloaded where needed to avoid duplicate <link rel="preload"> entries */}
      </head>
      <body className="min-h-screen bg-gray-900 text-gray-100">
        {/* Site JSON-LD (rendered server-side in root layout) */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              url: 'https://stats.tennismylife.org',
              name: 'TennisMyLife',
              alternateName: 'Tennis My Life',
              inLanguage: 'en',
              publisher: {
                '@type': 'Organization',
                name: 'TennisMyLife',
                url: 'https://stats.tennismylife.org',
                logo: {
                  '@type': 'ImageObject',
                  url: 'https://stats.tennismylife.org/logo.png'
                }
              },
              potentialAction: {
                '@type': 'SearchAction',
                target: {
                  '@type': 'EntryPoint',
                  urlTemplate: 'https://stats.tennismylife.org/players/{search_term_string}'
                },
                'query-input': 'required name=search_term_string'
              }
            }),
          }}
        />

        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'Organization',
              name: 'TennisMyLife',
              url: 'https://stats.tennismylife.org',
              logo: 'https://stats.tennismylife.org/logo.png',
              sameAs: [
                'https://x.com/TennisMyLife68'
              ]
            }),
          }}
        />

        {/* GA Listener */}
        <GAListener />
        {/* Client-side visit tracker: fires on initial load and route changes */}
        <TrackPageClient />
        {/* Matomo tracker (migrated from pages/_app.tsx) */}
        <MatomoClient />
        <TourProvider value={tour}>
        <Header tour={tour} />
        <main className="w-full px-0 py-6">
          {(() => {
            try {
              return children;
            } catch (e: any) {
              // Log thrown objects from child rendering (detect Next HTTP fallback digest)
              // eslint-disable-next-line no-console
              console.error('RootLayout caught error rendering children', { error: e, isHttpFallback: !!(e && typeof e === 'object' && 'digest' in e && String((e as any).digest).startsWith('NEXT_HTTP_ERROR_FALLBACK')), digest: (e && (e as any).digest) || null, stack: (e && (e as any).stack) || null });
              // Rethrow so Next's boundary handling proceeds as normal
              throw e;
            }
          })()}
        </main>
        </TourProvider>

        <footer className="text-sm text-gray-400 py-6 text-center space-y-2">
          <div>
            Official X:{" "}
            <a
              href="https://x.com/TennisMyLife68"
              target="_blank"
              rel="me noopener noreferrer"
              className="text-yellow-400 hover:text-yellow-300 underline underline-offset-2"
            >
              @TennisMyLife68
            </a>
          </div>
          <div>
            &copy; 2026 TennisMyLife - Tennis Data Records History
          </div>
        </footer>
      </body>
    </html>
  )
}
