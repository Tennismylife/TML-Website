import type { Metadata } from "next";
import { getTour } from "./tour";
import { tourPath, tourUrl } from "./tour-path";

const DEFAULT_OG_IMAGE = {
  url: "https://stats.tennismylife.org/og/site-preview.png",
  width: 1200,
  height: 630,
  alt: "TennisMyLife - Tennis Stats, Records & Matches Database",
};

function prefixWtaTitle(title: Metadata["title"]): Metadata["title"] {
  if (!title) return title;
  if (typeof title === "string") {
    if (/\b(?:WTA|ATP)\b/i.test(title)) return title;
    return `WTA ${title}`;
  }
  if (typeof title === "object" && "absolute" in title && title.absolute) {
    if (/\b(?:WTA|ATP)\b/i.test(title.absolute)) return title;
    return { ...title, absolute: `WTA ${title.absolute}` };
  }
  if (typeof title === "object" && "default" in title && title.default) {
    if (/\b(?:WTA|ATP)\b/i.test(title.default)) return title;
    return { ...title, default: `WTA ${title.default}` };
  }
  return title;
}

export async function tourMetadata<T extends object>(value: T | Promise<T>): Promise<T> {
  const metadata = await value;
  const tour = await getTour();
  const typed = metadata as Metadata;
  const ogImages = typed.openGraph?.images ? typed.openGraph.images : [DEFAULT_OG_IMAGE];

  if (tour === "ATP") {
    return {
      ...metadata,
      openGraph: {
        ...typed.openGraph,
        images: ogImages,
      },
    } as T;
  }

  const localUrl = (href: string | URL) => {
    if (typeof href === "string" && href.startsWith("/")) return tourPath(href, tour);
    return tourUrl(href.toString(), tour);
  };
  const { alternates, openGraph } = typed;
  const canonical = alternates?.canonical;
  const wtaTitle = prefixWtaTitle(typed.title);
  return {
    ...metadata,
    ...(wtaTitle ? { title: wtaTitle } : {}),
    ...(typeof canonical === "string" || canonical instanceof URL
      ? { alternates: { ...alternates, canonical: localUrl(canonical) } }
      : {}),
    openGraph: {
      ...openGraph,
      images: ogImages,
      ...(openGraph?.url ? { url: localUrl(openGraph.url) } : {}),
      ...(typeof openGraph?.title === "string" && !/\b(?:WTA|ATP)\b/i.test(openGraph.title)
        ? { title: `WTA ${openGraph.title}` }
        : {}),
    },
  } as T;
}
