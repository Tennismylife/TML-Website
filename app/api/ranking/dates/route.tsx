// File: app/api/ranking/dates/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTour } from "@/lib/tour";

export async function GET(_request: NextRequest) {
  try {
    // Snapshot ranking visibile: WTA dal 1975 (year-end 1975-1982 +
    // bisettimanale 1983); ATP senza limite, tutte le date nel DB.
    const from = (await getTour()) === "WTA" ? "1975-01-01" : "1900-01-01";
    const dates = await prisma.rankingDate.findMany({
      where: { date: { gte: new Date(from) } },
      select: { date: true },
      orderBy: { date: "desc" },
    });

    // Restituisci solo i valori come array di stringhe
    const dateStrings = dates.map(d => d.date.toISOString().split("T")[0]);

    return NextResponse.json({ dates: dateStrings });
  } catch (err: any) {
    console.error("Errore recupero date:", err.message);
    return NextResponse.json(
      { error: "Errore server durante il recupero delle date" },
      { status: 500 }
    );
  }
}
