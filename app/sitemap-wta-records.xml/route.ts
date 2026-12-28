import { recordTourPath } from "@/lib/record-tour-path";
import { metadataBase } from "@/lib/site";
import { urlEntry, xmlFooterUrlset, xmlHeaderUrlset } from "@/src/sitemaps/xml";
import wtaNarratives from "@/app/records/wta-narratives.json";

export function GET() {
  const narrativePaths = Object.keys(wtaNarratives)
    .filter((p) => !/best-of-5/i.test(p))
    .sort();

  const paths = new Set<string>(["/records", ...narrativePaths]);

  const entries = [...paths]
    .filter((path) => !path.includes("?"))
    .map((path) =>
      urlEntry({
        loc: new URL(recordTourPath(path, "WTA"), metadataBase).href,
      })
    );

  return new Response(xmlHeaderUrlset() + entries.join("") + xmlFooterUrlset(), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
