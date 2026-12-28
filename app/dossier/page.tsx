import type { Metadata } from "next";
import Link from "next/link";
import { tourMetadata } from "@/lib/tour-metadata";

export async function generateMetadata(): Promise<Metadata> {
  return tourMetadata({
    title: "WTA Historical Research Dossier (1968–1989) | TennisMyLife",
    description:
      "Read the abstract and download the full 334-page English dossier: The History of Women's Tennis in the Open Era (1968–1989) — tournaments, inclusion criteria, career titles and official source reconciliations.",
    alternates: { canonical: "https://stats.tennismylife.org/wta/dossier" },
    openGraph: {
      title: "The History of Women's Tennis in the Open Era (1968–1989) — WTA Dossier",
      description:
        "334 pages · 66 chapters · 22 seasons. Independent historical research dossier prepared by TennisMyLife for the Women's Tennis Association.",
      url: "https://stats.tennismylife.org/wta/dossier",
      siteName: "TennisMyLife",
      type: "article",
    },
  });
}

const RECONCILIATION_ROWS = [
  { metric: "Main-draw results (incl. team events)", before: "44,004", current: "44,210", delta: "+206" },
  { metric: "Qualifying results", before: "12,231", current: "12,227", delta: "−4" },
  { metric: "Individual-event groups in catalogue", before: "1,186", current: "1,193", delta: "+7" },
  { metric: "Individual-event catalogue results", before: "41,957", current: "42,156", delta: "+199" },
  { metric: "Recorded finals", before: "1,183", current: "1,191", delta: "+8" },
];

const CHAPTER_HIGHLIGHTS = [
  {
    group: "Methodology & Annual Catalogue",
    chapters: "Ch. 01–14, 30–32, 44–50, 60",
    points: [
      "Verified current database status and reconciliation decisions applied on 15 December 2026.",
      "The 1968–1973 transition to professional women's tennis and distinctions across circuits and special events.",
      "Regenerated edition-by-edition annual catalogue covering 1968–1989 (Chapter 13).",
      "Computer rankings origins, missing finals audits, walkover finals and the Dolan catalogue review.",
    ],
  },
  {
    group: "Player Case Studies",
    chapters: "Ch. 15–22, 24, 29, 33–34, 39, 43, 51–54, 56–57, 62–65",
    points: [
      "Margaret Court, Chris Evert, Billie Jean King, Martina Navratilova, Evonne Goolagong & Steffi Graf.",
      "Hana Mandlíková, Virginia Wade, Tracy Austin, Rosie Casals, Kerry Melville Reid & Ann Jones.",
      "Dedicated statistical review of the Evert–Navratilova rivalry without erasing historical context.",
      "Side-by-side WTA vs ITF title lists and resolution of invitational, Futures and exhibition events.",
    ],
  },
  {
    group: "Tournament Audits & Sources",
    chapters: "Ch. 16, 23, 25–28, 35–38, 40–42, 55, 58–59, 61, 66",
    points: [
      "Monte Carlo 1970, Auckland 1971, Rome 1972, Båstad 1972 and Beckenham 1973 integrations.",
      "Canadian Open (22 editions & Montréal 1980), Cincinnati, Japan Open, Beckenham and NSW Open.",
      "Wimbledon Ladies' Plate retained as a complete but separate historical honour roll (42 results).",
      "Full bibliography and accessible primary/secondary historical sources (Chapter 66).",
    ],
  },
];

export default function WtaDossierPage() {
  return (
    <main className="min-h-screen w-full px-4 sm:px-6 py-8 text-gray-100">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Hero */}
        <section
          className="relative overflow-hidden rounded-3xl border border-pink-400/30 bg-gradient-to-br from-[#2a1222] via-gray-900 to-gray-950 p-6 sm:p-10 shadow-2xl"
          style={{ boxShadow: "0 24px 64px -20px rgba(219, 39, 119, 0.35)" }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full blur-3xl opacity-25 bg-pink-500"
          />
          <div className="relative space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-pink-400/40 bg-pink-500/15 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-pink-200">
                Historical Research Dossier
              </span>
              <span className="inline-flex items-center rounded-full border border-white/15 bg-black/30 px-3 py-1 text-[11px] font-semibold text-gray-300">
                English Edition · 15 December 2026
              </span>
            </div>

            <div>
              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
                The History of Women&apos;s Tennis in the Open Era
              </h1>
              <p className="mt-3 text-base sm:text-lg text-pink-100/90 max-w-3xl leading-relaxed">
                Tournaments, inclusion and exclusion criteria, career titles and inconsistencies in
                official sources <strong className="text-white">(1968–1989)</strong> — an independent
                database-reconciled study prepared by TennisMyLife for the Women&apos;s Tennis Association.
              </p>
            </div>

            {/* Big Download Button */}
            <div className="pt-2 flex flex-wrap items-center gap-4">
              <a
                href="/api/wta/dossier"
                download="DOSSIER_WTA_Tennismylife.pdf"
                style={{
                  background: "linear-gradient(90deg, #db2777 0%, #be185d 50%, #e11d48 100%)",
                  color: "#FFFFFF",
                  WebkitTextFillColor: "#FFFFFF",
                  boxShadow: "0 12px 32px rgba(219, 39, 119, 0.45)",
                }}
                className="inline-flex items-center justify-center gap-3 rounded-2xl px-8 py-4 text-base sm:text-lg font-extrabold tracking-wide transition-transform duration-150 hover:scale-[1.02] active:scale-[0.99]"
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                </svg>
                <span>Download Full Dossier (PDF · 8.9 MB)</span>
              </a>

              <Link
                href="/wta"
                className="inline-flex items-center gap-2 rounded-2xl border border-white/20 bg-white/5 px-5 py-4 text-sm font-semibold text-gray-200 hover:bg-white/10 transition-colors"
              >
                ← Back to WTA Home
              </Link>
            </div>
          </div>
        </section>

        {/* Key Stats */}
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: "Pages", value: "334" },
            { label: "Chapters", value: "66" },
            { label: "Seasons Covered", value: "1968–1989" },
            { label: "Main-Draw Results", value: "44,210" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-white/10 bg-gray-900/80 p-5 text-center shadow-lg"
            >
              <div className="text-2xl sm:text-3xl font-extrabold text-pink-300 tabular-nums">
                {stat.value}
              </div>
              <div className="mt-1 text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">
                {stat.label}
              </div>
            </div>
          ))}
        </section>

        {/* Abstract */}
        <section className="rounded-2xl border border-white/10 bg-gray-900/85 p-6 sm:p-8 shadow-xl space-y-4">
          <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
            <span className="h-5 w-1 rounded-full bg-pink-500" />
            <h2 className="text-xl font-extrabold tracking-wide text-white uppercase">
              Abstract
            </h2>
          </div>

          <p className="text-sm sm:text-base text-gray-200 leading-relaxed">
            Reconstructing the history of women&apos;s professional tennis during the first two decades
            of the Open Era (<strong className="text-white">1968–1989</strong>) requires far more than
            copying published honour rolls. Overlapping circuits, competing tour structures,
            invitational tournaments, shared city names, play-offs mislabelled as qualifying matches,
            and inconsistencies between WTA, ITF and federation archives have long produced conflicting
            career totals across official sources.
          </p>

          <p className="text-sm sm:text-base text-gray-200 leading-relaxed">
            This <strong className="text-white">334-page independent research dossier</strong> documents
            the exact historical methodology, editorial criteria and edition-by-edition reconciliations
            applied to the TennisMyLife WTA database as of <strong className="text-white">15 December 2026</strong>.
            Chapter 01 records the verified database decisions actually implemented — including{" "}
            <strong className="text-white">244 new records across nine integrated editions</strong>,
            four internal play-offs reassigned from qualifying to the main draw, and 42 Wimbledon
            Ladies&apos; Plate results preserved separately — while Chapter 13 provides the complete
            updated annual catalogue regenerated directly from the reconciled database.
          </p>

          <p className="text-sm sm:text-base text-gray-200 leading-relaxed">
            Alongside the catalogue, the dossier examines concrete career and tournament case studies
            spanning Margaret Court, Billie Jean King, Chris Evert, Martina Navratilova, Evonne
            Goolagong, Steffi Graf, Hana Mandlíková, Virginia Wade, Tracy Austin, Rosie Casals and
            dozens of disputed events — offering a transparent, reproducible framework for cooperation
            and historical verification with the Women&apos;s Tennis Association.
          </p>
        </section>

        {/* Reconciliation Summary Table */}
        <section className="overflow-hidden rounded-2xl border border-white/10 bg-gray-900/85 shadow-xl">
          <div
            className="flex items-center justify-between px-6 py-3.5 border-b border-white/15"
            style={{ background: "linear-gradient(90deg, #db2777 0%, #be185d 50%, #db2777 100%)" }}
          >
            <h2
              className="text-sm font-extrabold uppercase tracking-[0.14em]"
              style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
            >
              Database Reconciliation Snapshot (Chapter 01)
            </h2>
            <span
              className="text-[11px] font-semibold opacity-90"
              style={{ color: "#FFFFFF", WebkitTextFillColor: "#FFFFFF" }}
            >
              1968–1989 Scope
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse text-sm">
              <thead>
                <tr className="bg-black/40 border-b border-white/10 text-gray-300">
                  <th className="px-5 py-3 text-left font-bold">Scope Metric</th>
                  <th className="px-5 py-3 text-right font-bold">Before Review</th>
                  <th className="px-5 py-3 text-right font-bold">Current Status</th>
                  <th className="px-5 py-3 text-right font-bold">Net Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {RECONCILIATION_ROWS.map((row) => (
                  <tr key={row.metric} className="hover:bg-white/5 transition-colors">
                    <td className="px-5 py-3 font-medium text-gray-100">{row.metric}</td>
                    <td className="px-5 py-3 text-right text-gray-400 tabular-nums">{row.before}</td>
                    <td className="px-5 py-3 text-right font-extrabold text-white tabular-nums">{row.current}</td>
                    <td className="px-5 py-3 text-right font-bold tabular-nums text-pink-300">{row.delta}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Chapter Highlights */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {CHAPTER_HIGHLIGHTS.map((section) => (
            <article
              key={section.group}
              className="rounded-2xl border border-white/10 bg-gray-900/80 p-5 shadow-lg space-y-3"
            >
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-pink-300">
                  {section.chapters}
                </div>
                <h3 className="mt-1 text-lg font-extrabold text-white">{section.group}</h3>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-gray-300 leading-relaxed list-disc pl-4">
                {section.points.map((pt) => (
                  <li key={pt}>{pt}</li>
                ))}
              </ul>
            </article>
          ))}
        </section>

        {/* Bottom CTA */}
        <section className="rounded-2xl border border-pink-400/25 bg-gradient-to-r from-[#2a1222] via-gray-900 to-[#2a1222] p-6 sm:p-8 text-center shadow-xl space-y-4">
          <h2 className="text-xl sm:text-2xl font-extrabold text-white">
            Read the complete 334-page PDF dossier
          </h2>
          <p className="text-sm text-gray-300 max-w-2xl mx-auto">
            Includes bookmarks for all 22 seasons (1968–1989) and all 66 chapters, reconciliation
            tables, edition-specific rationales and full bibliography.
          </p>
          <a
            href="/api/wta/dossier"
            download="DOSSIER_WTA_Tennismylife.pdf"
            style={{
              background: "linear-gradient(90deg, #db2777 0%, #be185d 50%, #e11d48 100%)",
              color: "#FFFFFF",
              WebkitTextFillColor: "#FFFFFF",
              boxShadow: "0 10px 28px rgba(219, 39, 119, 0.45)",
            }}
            className="inline-flex items-center justify-center gap-3 rounded-2xl px-9 py-4 text-base sm:text-lg font-extrabold tracking-wide transition-transform duration-150 hover:scale-[1.02] active:scale-[0.99]"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            <span>Download DOSSIER_WTA_Tennismylife.pdf</span>
          </a>
        </section>
      </div>
    </main>
  );
}
