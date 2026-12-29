import "server-only";
import { adminClient } from "@/lib/supabase/admin";
import type { Brand, Category, Faq, Guide, Product, Recipe, SiteFaq } from "@/lib/data";
import { SOCIAL_COLUMNS, type SocialPost } from "@/lib/social/pipeline";
import { requireAdmin } from "./auth";

/** Admin reads: service role (sees unpublished rows), never cached. Every call re-checks the session. */
async function db() {
  await requireAdmin();
  return adminClient();
}
function must<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

export type AdminProduct = Product & { is_published: boolean; legacy_id: number | null };
export type AdminRecipe = Recipe & { is_published: boolean; source: "manual" | "auto" };
export type AdminGuide = Guide & { is_published: boolean };
export type AdminAutoPost = {
  id: string;
  kind: "recipe" | "guide";
  keyword: string;
  topic: { title: string; angle?: string; keywords?: { en?: string; ms?: string; zh?: string } };
  status: "planned" | "writing" | "imaging" | "publishing" | "published" | "rejected" | "failed";
  slug: string | null;
  error: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
};
export type Inquiry = {
  id: string;
  kind: "general" | "wholesale" | "product" | "career";
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  message: string | null;
  product_slug: string | null;
  locale: string | null;
  page_url: string | null;
  status: "new" | "in_progress" | "closed" | "spam";
  created_at: string;
};

export async function adminBrands(): Promise<Brand[]> {
  return must(await (await db()).from("brands").select("*").order("sort"), "brands");
}
export async function adminCategories(): Promise<Category[]> {
  return must(await (await db()).from("categories").select("*").order("sort"), "categories");
}
export async function adminProducts(): Promise<AdminProduct[]> {
  return must(await (await db()).from("products").select("*").order("sort"), "products");
}
export async function adminRecipes(): Promise<AdminRecipe[]> {
  return must(await (await db()).from("recipes").select("*").order("published_at", { ascending: false }), "recipes");
}
export async function adminGuides(): Promise<AdminGuide[]> {
  return must(await (await db()).from("guides").select("*").order("published_at", { ascending: false }).order("sort"), "guides");
}
export async function adminAutoPosts(): Promise<AdminAutoPost[]> {
  return must(
    await (await db())
      .from("auto_posts")
      .select("id,kind,keyword,topic,status,slug,error,attempts,created_at,updated_at,published_at")
      .order("updated_at", { ascending: false })
      .limit(300),
    "auto posts",
  );
}
export async function adminAutoSettings(): Promise<{ enabled: boolean; slots: string[] }> {
  const res = await (await db()).from("auto_settings").select("enabled,slots").eq("id", 1).maybeSingle();
  return must(res, "auto settings") ?? { enabled: false, slots: [] };
}
export async function adminSocialPosts(): Promise<SocialPost[]> {
  return must(await (await db()).from("social_posts").select(SOCIAL_COLUMNS).order("created_at", { ascending: false }).limit(200), "social posts");
}
export async function adminSocialEnabled(): Promise<boolean> {
  const res = await (await db()).from("social_settings").select("enabled").eq("id", 1).maybeSingle();
  return Boolean(must(res, "social settings")?.enabled);
}
export async function adminFaqs(): Promise<SiteFaq[]> {
  return must(await (await db()).from("faqs").select("*").order("sort"), "faqs");
}
export async function adminInquiries(status?: string): Promise<Inquiry[]> {
  let q = (await db()).from("inquiries").select("*").order("created_at", { ascending: false }).limit(500);
  if (status && status !== "all") q = q.eq("status", status);
  return must(await q, "inquiries");
}

async function byId<T>(table: string, id: string): Promise<T | null> {
  if (id === "new") return null;
  const res = await (await db()).from(table).select("*").eq("id", id).maybeSingle();
  return must(res, table) as T | null;
}
export const adminProduct = (id: string) => byId<AdminProduct>("products", id);
export const adminCategory = (id: string) => byId<Category>("categories", id);
export const adminBrand = (id: string) => byId<Brand>("brands", id);
export const adminRecipe = (id: string) => byId<AdminRecipe>("recipes", id);
export const adminFaq = (id: string) => byId<SiteFaq>("faqs", id);
export const adminGuide = (id: string) => byId<AdminGuide>("guides", id);

export async function adminCounts() {
  const c = await db();
  const head = { count: "exact" as const, head: true };
  const [products, unpublished, recipes, faqs, newInquiries, inquiries] = await Promise.all([
    c.from("products").select("id", head),
    c.from("products").select("id", head).eq("is_published", false),
    c.from("recipes").select("id", head),
    c.from("faqs").select("id", head),
    c.from("inquiries").select("id", head).eq("status", "new"),
    c.from("inquiries").select("id", head),
  ]);
  return {
    products: products.count ?? 0,
    unpublished: unpublished.count ?? 0,
    recipes: recipes.count ?? 0,
    faqs: faqs.count ?? 0,
    newInquiries: newInquiries.count ?? 0,
    inquiries: inquiries.count ?? 0,
  };
}

export type { Faq };
