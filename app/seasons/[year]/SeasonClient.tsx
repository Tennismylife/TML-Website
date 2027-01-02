"use client";

import React, { useState } from "react";
import Link from "@/components/TourLink";
import TourneyCard from "./TourneyCard";
import SeasonFilters from "./SeasonFilters";

export interface TourneyTile {
  key: string;
  extractedId: string;
  slug?: string | null;
  surface?: string | null;
  name: string;
  date: string;
  year?: number | string | null;
  draw_size: string;
  hasFinal?: boolean;
  winner_ioc: string;
  winner: string;
  loser_ioc: string;
  loser: string;
  score: string;
  round?: string;
  level?: string;
  matches?: number;
}

export default function SeasonClient({
  year,
  tour,
  initialTournaments,
}: {
  year: string;
  tour: "ATP" | "WTA";
  initialTournaments: TourneyTile[];
}) {
  const [filteredTournaments, setFilteredTournaments] = useState<TourneyTile[]>(initialTournaments);

  return (
    <div className="mx-auto max-w-7xl p-6 min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white">
      <div className="bg-gradient-to-r from-yellow-400 to-green-600 p-8 rounded-lg mb-8 w-full">
        <h1 className="text-4xl font-bold">{year} {tour} Season</h1>
        <p className="text-xl mt-2">
          Explore all {initialTournaments.length} {tour} tournaments, champions and match results of {year}
        </p>

        <div className="mt-4">
          <Link
            href={`/seasons/${year}/records`}
            className="bg-gradient-to-r from-yellow-400 to-green-600 text-white px-5 py-3 rounded-lg hover:from-yellow-500 hover:to-green-700 transition-all duration-300 text-lg font-semibold shadow-lg hover:shadow-xl transform hover:scale-105 inline-block"
          >
            View {year} Season Records
          </Link>
        </div>
      </div>

      <SeasonFilters
        tournaments={initialTournaments}
        onFiltered={setFilteredTournaments}
      />

      {filteredTournaments.length === 0 ? (
        <p>No tournaments found for {year}</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredTournaments.map((t) => (
            <TourneyCard key={t.key} tourney={t} />
          ))}
        </div>
      )}
    </div>
  );
}
