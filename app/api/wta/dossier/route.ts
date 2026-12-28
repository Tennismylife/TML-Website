import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const FILE_NAME = "DOSSIER_WTA_Tennismylife.pdf";

export async function GET() {
  try {
    const filePath = path.join(process.cwd(), "data", FILE_NAME);
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: "Dossier PDF not found" }, { status: 404 });
    }

    const stat = fs.statSync(filePath);
    const buffer = fs.readFileSync(filePath);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${FILE_NAME}"`,
        "Content-Length": String(stat.size),
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (err) {
    console.error("[api/wta/dossier] error:", err);
    return NextResponse.json({ error: "Unable to serve dossier PDF" }, { status: 500 });
  }
}
