import { LOCALES, localePath } from "@/lib/i18n";
import { absoluteUrl, languageAlternates } from "@/lib/seo";
import { mediaUrl } from "@/lib/media";
import { liveContentClient } from "@/lib/supabase/server";
import { RECIPE_TOPICS } from "@/lib/recipe-topics";

/**
 * /sitemap.xml, built from the database when it is requested (the CDN keeps it for 10 minutes).
 *
 * Deliberately not the `sitemap.ts` file convention. That version was pre-built at deploy time and
 * its hourly refresh did not take effect on Vercel, so the live sitemap kept the last deploy's
 * content while new recipes and guides were published every day. Reading the database on request
 * cannot go stale that way. `npm run qa` checks the sitemap against the /recipes and /guides pages.
 *
 * A new fixed page goes in STATIC_PAGES; database content is picked up automatically.
 */
export const dynamic = "force-dynamic";

type Freq = "weekly" | "monthly" | "yearly";
type Entry = { path: string; priority: number; changefreq: Freq; lastmod?: string | null; images?: string[] };

const STATIC_PAGES: Entry[] = [
  { path: "/", priority: 1, changefreq: "weekly" },
  { path: "/products", priority: 0.9, changefreq: "weekly" },
  { path: "/wholesale", priority: 0.9, changefreq: "monthly" },
  { path: "/brands", priority: 0.7, changefreq: "monthly" },
  { path: "/recipes", priority: 0.7, changefreq: "weekly" },
  { path: "/guides", priority: 0.7, changefreq: "monthly" },
  { path: "/about", priority: 0.7, changefreq: "yearly" },
  { path: "/contact", priority: 0.8, changefreq: "yearly" },
  { path: "/faq", priority: 0.6, changefreq: "monthly" },
  { path: "/careers", priority: 0.4, changefreq: "monthly" },
  { path: "/privacy", priority: 0.2, changefreq: "yearly" },
];

type Row = {
  slug: string;
  updated_at: string | null;
  id?: string;
  parent_id?: string | null;
  category_id?: string | null;
  image_path?: string | null;
  images?: { path: string }[] | null;
  product_slugs?: string[] | null;
};

/** Every row of a table, read in pages so the API's 1,000-row cap can never silently shorten the sitemap. */
async function rows(table: string, columns: string, publishedOnly: boolean): Promise<Row[]> {
  const PAGE = 1000;
  const db = liveContentClient();
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const all = db.from(table).select(columns);
    const { data, error } = await (publishedOnly ? all.eq("is_published", true) : all).order("slug").range(from, from + PAGE - 1);
    if (error) throw new Error(`sitemap: ${table}: ${error.message}`);
    const page = (data ?? []) as unknown as Row[];
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const newest = (list: Row[]) => list.reduce<string | null>((max, r) => (r.updated_at && (!max || r.updated_at > max) ? r.updated_at : max), null);
const urls = (paths: (string | null | undefined)[]) => paths.map((p) => mediaUrl(p)).filter((u): u is string => Boolean(u));

export async function GET() {
  const [categories, products, brands, recipes, guides] = await Promise.all([
    rows("categories", "id,slug,parent_id,updated_at", false),
    rows("products", "slug,category_id,images,updated_at", true),
    rows("brands", "slug,updated_at", false),
    rows("recipes", "slug,image_path,product_slugs,updated_at", true),
    rows("guides", "slug,image_path,updated_at", true),
  ]);

  // Listing pages change whenever something in them does.
  const listingChanged: Record<string, string | null> = { "/products": newest(products), "/recipes": newest(recipes), "/guides": newest(guides) };

  // Recipe collections (/recipes/egg-tofu-recipes …): same rule as liveTopics() in src/lib/recipe-topics.ts.
  const lineSlug = new Map(categories.map((c) => [c.id, c.slug]));
  const collections = RECIPE_TOPICS.flatMap((topic) => {
    const mine = new Set(
      products.filter((p) => topic.categories.includes(lineSlug.get(p.category_id ?? "") ?? "") || topic.product?.test(p.slug)).map((p) => p.slug),
    );
    const inTopic = recipes.filter((r) => (r.product_slugs ?? []).some((s) => mine.has(s)));
    return inTopic.length >= 3 ? [{ path: `/recipes/${topic.slug}`, priority: 0.75, changefreq: "weekly" as const, lastmod: newest(inTopic) }] : [];
  });

  const entries: Entry[] = [
    ...STATIC_PAGES.map((pg) => ({ ...pg, lastmod: listingChanged[pg.path] })),
    ...categories.map((c) => ({ path: `/products/${c.slug}`, priority: c.parent_id ? 0.8 : 0.85, changefreq: "weekly" as const, lastmod: c.updated_at })),
    ...products.map((p) => ({ path: `/products/${p.slug}`, priority: 0.8, changefreq: "monthly" as const, lastmod: p.updated_at, images: urls((p.images ?? []).map((i) => i.path)) })),
    ...brands.map((b) => ({ path: `/brands/${b.slug}`, priority: 0.6, changefreq: "monthly" as const, lastmod: b.updated_at })),
    ...collections,
    ...recipes.map((r) => ({ path: `/recipes/${r.slug}`, priority: 0.6, changefreq: "monthly" as const, lastmod: r.updated_at, images: urls([r.image_path]) })),
    ...guides.map((g) => ({ path: `/guides/${g.slug}`, priority: 0.7, changefreq: "monthly" as const, lastmod: g.updated_at, images: urls([g.image_path]) })),
  ];

  // One <url> per page per language, each listing all its language versions.
  const xml: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
  ];
  for (const e of entries) {
    const alternates = Object.entries(languageAlternates(e.path))
      .map(([lang, href]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${esc(href)}"/>`)
      .join("");
    const images = (e.images ?? []).map((u) => `<image:image><image:loc>${esc(u)}</image:loc></image:image>`).join("");
    const lastmod = e.lastmod ? `<lastmod>${new Date(e.lastmod).toISOString()}</lastmod>` : "";
    for (const l of LOCALES) {
      xml.push(
        `<url><loc>${esc(absoluteUrl(localePath(l, e.path)))}</loc>${lastmod}<changefreq>${e.changefreq}</changefreq><priority>${e.priority}</priority>${alternates}${images}</url>`,
      );
    }
  }
  xml.push("</urlset>");

  return new Response(xml.join("\n") + "\n", {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=600" },
  });
}
