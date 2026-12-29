import Link from "next/link";
import clsx from "clsx";
import { ArrowRight } from "lucide-react";
import type { Catalog, Guide, Recipe } from "@/lib/data";
import type { Dictionary } from "@/i18n/dictionaries/en";
import { fmt, localePath, t, type Locale } from "@/lib/i18n";
import { itemListJsonLd } from "@/lib/seo";
import { mediaUrl } from "@/lib/media";
import { guidesFor } from "@/lib/guides";
import { topicCategorySlugs, type LiveTopic } from "@/lib/recipe-topics";
import { PageHeader } from "@/components/ui/page-header";
import { JsonLd } from "@/components/seo/json-ld";
import { H2_CLASS } from "@/components/ui/section-heading";
import { Rail } from "@/components/ui/rail";
import { GuideLinks } from "@/components/guide/guide-card";
import { ProductGrid, toCardData } from "@/components/product/product-card";
import { RecipeCard } from "./recipe-card";

const topicHref = (locale: Locale, topic: { slug: string }) => localePath(locale, `/recipes/${topic.slug}`);

/**
 * Pill links to the recipe collections. `all` adds an "All" pill for /recipes; `current` marks the open one.
 * Phones: one swipeable row with the open collection moved to the front. Larger screens: wrapped rows.
 */
export function TopicChips({ topics, locale, dict: d, current, all, className }: { topics: LiveTopic[]; locale: Locale; dict: Dictionary; current?: string; all?: boolean; className?: string }) {
  if (topics.length === 0) return null;
  const pill = (active: boolean) =>
    clsx(
      "shrink-0 snap-start whitespace-nowrap rounded-full border border-line px-4 py-2 text-sm font-medium transition",
      active ? "bg-ink text-white max-sm:-order-1" : "bg-white text-ink-soft hover:border-ink/30",
    );
  return (
    <nav
      aria-label={d.recipes.browse}
      className={clsx(
        "-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        "sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0",
        className,
      )}
    >
      {all && (
        <Link href={localePath(locale, "/recipes")} aria-current={current ? undefined : "page"} className={clsx(pill(!current), "max-sm:-order-2")}>
          {d.products.filterAll}
        </Link>
      )}
      {topics.map((topic) => (
        <Link key={topic.slug} href={topicHref(locale, topic)} aria-current={topic.slug === current ? "page" : undefined} className={pill(topic.slug === current)}>
          {d.recipes.topics[topic.key].title}
        </Link>
      ))}
    </nav>
  );
}

/** Text link to a collection: "See all 15 recipes →". */
export function TopicLink({ topic, locale, dict: d, className }: { topic: LiveTopic; locale: Locale; dict: Dictionary; className?: string }) {
  return (
    <Link
      href={topicHref(locale, topic)}
      className={clsx("inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline decoration-line underline-offset-4 transition-colors hover:decoration-ink", className)}
    >
      {d.recipes.topics[topic.key].title} · {fmt(d.recipes.seeAll, { n: topic.recipes.length })}
      <ArrowRight className="size-4" aria-hidden />
    </Link>
  );
}

/** Recipes for a product line or series page: a few of the newest plus links to each collection. */
export function TopicRecipes({ topics, locale, dict: d }: { topics: LiveTopic[]; locale: Locale; dict: Dictionary }) {
  if (topics.length === 0) return null;
  const seen = new Set<string>();
  const newest = topics
    .flatMap((x) => x.recipes)
    .filter((r) => !seen.has(r.slug) && seen.add(r.slug))
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
    .slice(0, 3);
  return (
    <section className="container-x py-10 sm:py-14">
      <h2 className={`mb-5 sm:mb-8 ${H2_CLASS}`}>{topics.length === 1 ? d.recipes.topics[topics[0].key].title : d.recipes.title}</h2>
      <Rail>
        {newest.map((r) => (
          <RecipeCard key={r.slug} recipe={r} locale={locale} dict={d} stack />
        ))}
      </Rail>
      <div className="mt-6 flex flex-col items-start gap-3">
        {topics.map((topic) => (
          <TopicLink key={topic.slug} topic={topic} locale={locale} dict={d} />
        ))}
      </div>
    </section>
  );
}

/** A collection page: every recipe that uses the ingredient, the products themselves and the guides about them. */
export function TopicView({ topic, topics, catalog, guides, locale, dict: d }: { topic: LiveTopic; topics: LiveTopic[]; catalog: Catalog; guides: Guide[]; locale: Locale; dict: Dictionary }) {
  const p = (path: string) => localePath(locale, path);
  const copy = d.recipes.topics[topic.key];
  const products = topic.products.slice(0, 8).map((x) => toCardData(x, locale, x.brand_id ? catalog.brandById.get(x.brand_id) : undefined));
  const item = (r: Recipe) => ({ name: t(r.title, locale) ?? r.slug, url: p(`/recipes/${r.slug}`), image: mediaUrl(r.image_path) });

  return (
    <>
      <PageHeader
        crumbs={[
          { name: d.common.breadcrumbHome, href: p("/") },
          { name: d.recipes.title, href: p("/recipes") },
          { name: copy.title, href: topicHref(locale, topic) },
        ]}
        eyebrow={d.recipes.title}
        title={copy.title}
        lead={copy.lead}
      >
        <TopicChips topics={topics} locale={locale} dict={d} current={topic.slug} all className="mt-6 sm:mt-8" />
      </PageHeader>

      <section className="container-x py-8 sm:py-12">
        <p className="mb-4 text-sm text-muted sm:mb-5">{fmt(d.recipes.count, { n: topic.recipes.length })}</p>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {topic.recipes.map((r) => (
            <RecipeCard key={r.slug} recipe={r} locale={locale} dict={d} />
          ))}
        </div>
      </section>

      {products.length > 0 && (
        <section className="container-x py-10 sm:py-14">
          <h2 className={`mb-5 sm:mb-8 ${H2_CLASS}`}>{d.recipes.topicProducts}</h2>
          <ProductGrid products={products} rail />
        </section>
      )}

      <GuideLinks guides={guidesFor(guides, topicCategorySlugs(topic, catalog))} locale={locale} dict={d} title={d.guides.helpful} />

      <JsonLd data={itemListJsonLd(topic.recipes.map(item))} />
    </>
  );
}
