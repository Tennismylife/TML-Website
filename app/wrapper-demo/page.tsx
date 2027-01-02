import React from 'react'
import type { Metadata } from 'next'
import ServerWrapper from '../../components/ServerWrapper'
import LatestMatchesClient from '../../components/LatestMatchesClient'

export const metadata: Metadata = {
  title: 'Wrapper Demo',
  robots: { index: false, follow: false },
}

type PageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function Page({ searchParams }: PageProps) {
  const sp = (await searchParams) ?? {}
  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-4">Wrapper Demo</h1>
      <p className="mb-4">This page demonstrates rendering a client component via a server-side wrapper and passing URL search params to it.</p>
      <ServerWrapper Component={LatestMatchesClient} searchParams={sp} />
    </div>
  )
}
