"use client";

import Link from "@/components/TourLink";
import Image from "next/image";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { useEffect, useRef } from "react";
import { tourPath } from "@/lib/tour-path";
import GlobalSearch from "@/components/GlobalSearch";

export default function Header({ tour }: { tour: "ATP" | "WTA" }) {
  const pathname = usePathname();
  const recordsPath = tourPath("/records", tour);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const links = Array.from(nav.querySelectorAll('a')) as HTMLAnchorElement[];

    links.forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (href === pathname) {
        a.style.setProperty('color', 'var(--tour-accent)', 'important');
        a.style.setProperty('font-weight', '600', 'important');
      } else {
        a.style.setProperty('color', '#FFFFFF', 'important');
        a.style.removeProperty('font-weight');
      }
    });
  }, [pathname, tour]);

  const linkClass = (href: string) =>
    clsx(
      "transition-colors",
      pathname === tourPath(href, tour)
        ? clsx("font-semibold", tour === "WTA" ? "text-pink-300" : "text-yellow-400")
        : clsx("text-white", tour === "WTA" ? "hover:text-pink-300" : "hover:text-yellow-400")
    );

  return (
    <header className="bg-gray-800/95 border-b border-gray-700 w-full text-white">
      <div className="flex flex-wrap items-center w-full px-4 py-3 gap-4">

        {/* LOGO */}
        <Link href="/" className="flex-shrink-0">
          <Image
            src="/logo.webp"
            alt="Site logo"
            width={140}
            height={40}
            priority
            unoptimized
            className="object-contain"
          />
        </Link>

        {/* NAV */}
        <nav ref={navRef} aria-label="Primary" className="order-last flex w-full flex-wrap gap-4 xl:order-none xl:w-auto">
          <Link href="/" className={linkClass("/")}>Home</Link>
          <Link href="/tournaments" className={linkClass("/tournaments")}>Tournaments</Link>
          <Link href="/seasons" className={linkClass("/seasons")}>Seasons</Link>
          <Link href="/statistics" className={linkClass("/statistics")}>Statistics</Link>
          <Link href="/h2h" className={linkClass("/h2h")}>H2H</Link>
          <Link href="/ranking" className={linkClass("/ranking")}>Rankings</Link>
          {tour === "ATP" && <Link href="/rankingtables" className={linkClass("/rankingtables")}>Ranking Tables</Link>}
          <Link href={recordsPath} className={linkClass(recordsPath)}>Match Records</Link>
          {tour === "ATP" && <Link href="/recordsranking" className={linkClass("/recordsranking")}>Ranking Records</Link>}
          {/* Link alla nuova pagina Tennis Match Database */}
          <Link href="/tennis-match-database" className={linkClass("/tennis-match-database")}>Match Database</Link>
          <Link href="/blog" className={linkClass("/blog")}>Blog</Link>
          {tour === "WTA" && (
            <Link
              href="/dossier"
              style={{
                background: "linear-gradient(90deg, #db2777 0%, #be185d 100%)",
                color: "#FFFFFF",
                WebkitTextFillColor: "#FFFFFF",
                boxShadow: "0 0 14px rgba(219, 39, 119, 0.4)",
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-pink-300/40 px-3.5 py-0.5 text-xs sm:text-sm font-extrabold tracking-wide transition-transform duration-150 hover:scale-105"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 2v6h6M8 13h8M8 17h5" />
              </svg>
              <span>WTA Dossier</span>
            </Link>
          )}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <GlobalSearch tour={tour} />
          <form action="/api/tour" method="post" aria-label="Tennis tour" className="flex shrink-0 rounded-lg border border-gray-600">
            <input type="hidden" name="returnTo" value={pathname ?? "/"} />
            {(["ATP", "WTA"] as const).map((option) => (
              <button
                key={option}
                type="submit"
                name="tour"
                value={option}
                aria-pressed={tour === option}
                className={clsx("rounded-md px-3 py-1.5 text-sm font-semibold", tour === option ? (option === "WTA" ? "bg-rose-700/80 text-white" : "bg-yellow-400 text-gray-900") : "hover:bg-gray-700")}
              >
                {option}
              </button>
            ))}
          </form>
        </div>
      </div>
    </header>
  );
}
