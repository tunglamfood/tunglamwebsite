import type { Catalog, Guide, Product, Recipe } from "@/lib/data";
import { getDictionary } from "@/i18n";
import { localePath, t, type Locale } from "@/lib/i18n";
import { SITE } from "@/lib/site";
import { liveTopics, topicsWith, type TopicKey } from "@/lib/recipe-topics";

/**
 * Captions for Facebook and Instagram, built only from text that is already published on the
 * website (titles, excerpts, product descriptions, guide summaries) in 中文, BM and English.
 * Nothing here is written by AI at posting time: posts go out with no approval step, so they
 * say only what the site already says.
 */
export type SocialKind = "recipe" | "product" | "guide";

export type SocialDraft = {
  kind: SocialKind;
  refSlug: string;
  /** English title, for the admin list. */
  title: string;
  /** Path of the source image in the media bucket. */
  image: string;
  /** Product pack shots are fitted whole on a white square; dish photos are cropped to fill. */
  contain: boolean;
  /** Recipe and guide photos are AI-generated; product photos are real pack shots. */
  aiImage: boolean;
  captions: { facebook: string; instagram: string };
};

/** Caption languages, in the order they appear. */
const ORDER: Locale[] = ["zh", "ms", "en"];
const SEP: Record<Locale, string> = { zh: "｜", ms: " — ", en: " — " };

/** Instagram allows five hashtags a post: the brand, the ingredient (中文 / BM / English) and one for the kind of post. */
const MAX_TAGS = 5;
const HASHTAGS: Record<TopicKey, string[]> = {
  eggTofu: ["#鸡蛋豆腐", "#TauhuTelur", "#EggTofu"],
  silkenTofu: ["#嫩豆腐", "#TauhuLembut", "#SilkenTofu"],
  tofuPuffs: ["#豆卜", "#TauhuPok", "#TauPok"],
  firmTofu: ["#豆干", "#TauhuKeras", "#TauKwa"],
  fishBalls: ["#鱼丸", "#BebolaIkan", "#FishBall"],
  fishCake: ["#鱼饼", "#KekIkan", "#FishCake"],
  fishPaste: ["#鱼浆", "#IsiIkan", "#FishPaste"],
  quailEggs: ["#鹌鹑蛋", "#TelurPuyuh", "#QuailEggs"],
  cincau: ["#仙草", "#Cincau", "#GrassJelly"],
  cendol: ["#煎蕊", "#Cendol"],
};
const KIND_TAGS: Record<SocialKind, string[]> = {
  recipe: ["#ResipiMudah", "#MalaysianFood", "#家常菜"],
  product: ["#MadeInMalaysia", "#Perak"],
  guide: ["#TipsDapur", "#KitchenTips", "#烹饪小贴士"],
};
const LINK_LABEL: Record<SocialKind, string> = {
  recipe: "食谱 · Resipi · Recipe",
  product: "产品 · Produk · Product",
  guide: "指南 · Panduan · Guide",
};

/** Guide summaries use a little Markdown: keep the words, drop the marks. */
const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

function body(lines: (l: Locale) => { head: string | undefined; text: string | undefined }) {
  return ORDER.map((l) => {
    const { head, text } = lines(l);
    if (!head) return null;
    return text ? `${head}${SEP[l]}${plain(text)}` : head;
  })
    .filter(Boolean)
    .join("\n\n");
}

function captions(kind: SocialKind, path: string, text: string, topicTags: string[], extra?: string) {
  const url = (source: string) => `${SITE.url}${localePath("en", path)}?utm_source=${source}&utm_medium=social&utm_campaign=auto`;
  const hashtags = ["#TungLamFood", ...topicTags, ...KIND_TAGS[kind]].slice(0, MAX_TAGS).join(" ");
  const tail = extra ? `\n\n${extra}` : "";
  return {
    facebook: `${text}\n\n👉 ${LINK_LABEL[kind]}: ${url("facebook")}${tail}\n\n${hashtags}`,
    // Instagram captions cannot hold clickable links, so the address is written out to type or search.
    instagram: `${text}\n\n👉 ${LINK_LABEL[kind]}: ${SITE.url.replace(/^https?:\/\//, "")}${localePath("en", path)}${tail}\n\n${hashtags}`,
  };
}

/** Hashtags for the ingredient a post is about (its first collection). */
function topicTags(productSlugs: string[], recipes: Recipe[], catalog: Catalog): string[] {
  const topic = topicsWith(liveTopics(recipes, catalog), productSlugs)[0];
  return topic ? HASHTAGS[topic.key] : [];
}

export function recipeDraft(r: Recipe, recipes: Recipe[], catalog: Catalog): SocialDraft | null {
  if (!r.image_path || !r.title.en) return null;
  const text = body((l) => ({ head: r.title[l], text: r.excerpt[l] }));
  return {
    kind: "recipe",
    refSlug: r.slug,
    title: r.title.en,
    image: r.image_path,
    contain: false,
    aiImage: true,
    captions: captions("recipe", `/recipes/${r.slug}`, text, topicTags(r.product_slugs, recipes, catalog)),
  };
}

export function productDraft(p: Product, recipes: Recipe[], catalog: Catalog): SocialDraft | null {
  const image = p.images[0]?.path;
  if (!image || !p.name.en) return null;
  const text = body((l) => ({ head: p.name[l], text: p.short[l] }));
  const wholesale = `${ORDER.map((l) => getDictionary(l).cta.wholesale).join(" · ")}: WhatsApp ${SITE.phoneDisplay}`;
  return {
    kind: "product",
    refSlug: p.slug,
    title: p.name.en,
    image,
    contain: true,
    aiImage: false,
    captions: captions("product", `/products/${p.slug}`, text, topicTags([p.slug], recipes, catalog), wholesale),
  };
}

export function guideDraft(g: Guide, recipes: Recipe[], catalog: Catalog): SocialDraft | null {
  if (!g.image_path || !g.title.en) return null;
  // The first "In short" sentence is the answer to the guide's question.
  const text = body((l) => ({ head: g.title[l], text: t(g.summary, l)?.[0] ?? g.lead[l] }));
  return {
    kind: "guide",
    refSlug: g.slug,
    title: g.title.en,
    image: g.image_path,
    contain: false,
    aiImage: true,
    captions: captions("guide", `/guides/${g.slug}`, text, topicTags(g.product_slugs, recipes, catalog)),
  };
}
