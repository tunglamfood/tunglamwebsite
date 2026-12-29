import type { Catalog, Product, Recipe } from "@/lib/data";
import type { Dictionary } from "@/i18n/dictionaries/en";

/**
 * Recipe collections by ingredient: /recipes/egg-tofu-recipes, /recipes/fish-ball-recipes …
 * They share the /recipes/[slug] route with single recipes (as product lines share /products/[slug]),
 * so every slug ends in "-recipes" and the auto-content pipeline reserves them.
 *
 * A recipe belongs to a collection when one of its products does: by product line (`categories`)
 * or, for fish balls and fish cakes (which sit in pack-size lines, not their own), by product slug.
 * Titles and intros live in the dictionaries under `recipes.topics`.
 */
export type TopicKey = keyof Dictionary["recipes"]["topics"];
export type RecipeTopic = { key: TopicKey; slug: string; categories: string[]; product?: RegExp };

export const RECIPE_TOPICS: RecipeTopic[] = [
  { key: "eggTofu", slug: "egg-tofu-recipes", categories: ["egg-tofu"] },
  { key: "silkenTofu", slug: "silken-tofu-recipes", categories: ["silken-tofu-box", "silken-tofu-tube"] },
  { key: "tofuPuffs", slug: "tofu-puff-recipes", categories: ["tofu-puffs"] },
  { key: "firmTofu", slug: "firm-tofu-recipes", categories: ["firm-tofu"] },
  { key: "fishBalls", slug: "fish-ball-recipes", categories: [], product: /fish-ball|bebola/ },
  { key: "fishCake", slug: "fish-cake-recipes", categories: [], product: /fish-cake|kek-ikan/ },
  { key: "fishPaste", slug: "fish-paste-recipes", categories: ["fish-paste"] },
  { key: "quailEggs", slug: "quail-egg-recipes", categories: ["peeled-quail-eggs"] },
  { key: "cincau", slug: "cincau-recipes", categories: ["cincau-grass-jelly"] },
  { key: "cendol", slug: "cendol-recipes", categories: ["cendol"] },
];

/** Slugs a single recipe may never take. */
export const TOPIC_SLUGS = RECIPE_TOPICS.map((t) => t.slug);

/** A collection with fewer recipes than this has no page (no thin pages). */
const MIN_RECIPES = 3;

export type LiveTopic = RecipeTopic & { recipes: Recipe[]; products: Product[] };

function has(topic: RecipeTopic, product: Product, catalog: Catalog) {
  const line = product.category_id ? catalog.categoryById.get(product.category_id)?.slug : undefined;
  return (line !== undefined && topic.categories.includes(line)) || Boolean(topic.product?.test(product.slug));
}

/** Collections that have a page, each with its recipes (newest first) and its products. */
export function liveTopics(recipes: Recipe[], catalog: Catalog): LiveTopic[] {
  return RECIPE_TOPICS.map((topic) => {
    const products = catalog.products.filter((p) => has(topic, p, catalog));
    const slugs = new Set(products.map((p) => p.slug));
    return { ...topic, products, recipes: recipes.filter((r) => r.product_slugs.some((s) => slugs.has(s))) };
  }).filter((t) => t.recipes.length >= MIN_RECIPES);
}

/** The collections whose products include any of these. */
export function topicsWith(topics: LiveTopic[], productSlugs: string[]): LiveTopic[] {
  return topics.filter((t) => t.products.some((p) => productSlugs.includes(p.slug)));
}

/** Product-line slugs (and their series) of a collection's products, for picking related guides. */
export function topicCategorySlugs(topic: LiveTopic, catalog: Catalog): string[] {
  const out = new Set<string>();
  for (const p of topic.products) {
    const line = p.category_id ? catalog.categoryById.get(p.category_id) : undefined;
    if (line) out.add(line.slug);
  }
  for (const slug of [...out]) {
    const series = catalog.seriesOf(catalog.categories.find((c) => c.slug === slug));
    if (series) out.add(series.slug);
  }
  return [...out];
}

/**
 * Recipes to show under a recipe: same product first, then same collection, then same course;
 * ties go to the newest. Falls back to the newest recipes when nothing is related.
 */
export function relatedRecipes(recipe: Recipe, recipes: Recipe[], topics: LiveTopic[], limit = 3): Recipe[] {
  const mine = new Set(topicsWith(topics, recipe.product_slugs).map((t) => t.slug));
  const scored = recipes
    .filter((r) => r.id !== recipe.id)
    .map((r, i) => {
      const sameProduct = r.product_slugs.filter((s) => recipe.product_slugs.includes(s)).length;
      const sameTopic = topicsWith(topics, r.product_slugs).filter((t) => mine.has(t.slug)).length;
      const sameCourse = r.course?.en && r.course.en === recipe.course?.en ? 1 : 0;
      return { r, i, score: sameProduct * 4 + sameTopic * 2 + sameCourse };
    });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map((x) => x.r);
}
