import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-16 text-center text-gray-100">
      <p className="text-sm font-semibold uppercase tracking-widest text-yellow-400">404 Error</p>
      <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold text-white">Page not found</h1>
      <p className="mt-3 text-base text-gray-400">
        The requested player, tournament, season or record page does not exist or may have been moved.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3 text-sm font-semibold">
        <Link href="/" className="rounded-lg bg-yellow-400 px-4 py-2 text-gray-900 hover:bg-yellow-300 transition-colors">
          ATP Home
        </Link>
        <Link href="/wta" className="rounded-lg bg-pink-600 px-4 py-2 text-white hover:bg-pink-500 transition-colors">
          WTA Home
        </Link>
        <Link href="/records" className="rounded-lg border border-gray-600 px-4 py-2 text-gray-200 hover:bg-gray-800 transition-colors">
          Records
        </Link>
        <Link href="/tournaments" className="rounded-lg border border-gray-600 px-4 py-2 text-gray-200 hover:bg-gray-800 transition-colors">
          Tournaments
        </Link>
        <Link href="/ranking" className="rounded-lg border border-gray-600 px-4 py-2 text-gray-200 hover:bg-gray-800 transition-colors">
          Rankings
        </Link>
      </div>
    </div>
  );
}
