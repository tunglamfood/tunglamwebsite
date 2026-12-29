import "server-only";
import { getCatalog, getGuides, getRecipes } from "@/lib/data";
import { mediaUrl } from "@/lib/media";
import { adminClient } from "@/lib/supabase/admin";
import { guideDraft, productDraft, recipeDraft, type SocialDraft, type SocialKind } from "./content";
import { makeSocialImage } from "./image";
import { bridgeConfigured, createPost, listAccounts, postResults, type BridgeAccount } from "./postbridge";

/**
 * Facebook + Instagram posts, made from what is already published on the website and sent through
 * Post Bridge with no approval step.
 *   plan     WEEK says which kind of post goes out on which day (Malaysia time)
 *   pick     the next recipe / product / guide that has not been posted yet
 *   send     square JPEG into the media bucket → Post Bridge → row in social_posts
 *   collect  read back, per account, whether it went out and the link to it
 */
export type SocialResult = { account_id: number; platform: string; username: string; success: boolean | null; url: string | null; error: string | null };
export type SocialStatus = "sending" | "sent" | "posted" | "failed" | "skipped";
export type SocialPost = {
  id: string;
  kind: SocialKind;
  ref_slug: string;
  title: string;
  captions: { facebook: string; instagram: string };
  image_path: string;
  ai_image: boolean;
  status: SocialStatus;
  bridge_post_id: string | null;
  results: SocialResult[];
  error: string | null;
  created_at: string;
  updated_at: string;
  posted_at: string | null;
};
export const SOCIAL_COLUMNS = "id,kind,ref_slug,title,captions,image_path,ai_image,status,bridge_post_id,results,error,created_at,updated_at,posted_at";

/** Day of the week in Malaysia (0 = Sunday) → what is posted that day. Other days: nothing. */
export const WEEK: Partial<Record<number, SocialKind>> = { 1: "recipe", 3: "product", 5: "guide", 6: "recipe" };
export const KINDS: SocialKind[] = ["recipe", "product", "guide"];

const MYT = 8 * 3600_000;
const mytDate = (d: Date | string = new Date()) => new Date(new Date(d).getTime() + MYT).toISOString().slice(0, 10);
const mytDay = () => new Date(Date.now() + MYT).getUTCDay();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

/** Post Bridge reports a platform's refusal as text or as an object with a message. */
function reason(error: unknown): string {
  if (typeof error === "string" && error) return error.slice(0, 400);
  const inner = (error as { message?: unknown } | null)?.message;
  if (typeof inner === "string" && inner) return inner.slice(0, 400);
  return error ? JSON.stringify(error).slice(0, 400) : "Rejected by the platform";
}

export async function getSocialEnabled(): Promise<boolean> {
  const { data } = await adminClient().from("social_settings").select("enabled").eq("id", 1).maybeSingle();
  return Boolean(data?.enabled);
}

/** What has been posted or skipped so far, newest first (only the columns the picker needs). */
async function history() {
  const { data, error } = await adminClient().from("social_posts").select("kind,ref_slug,status,created_at").order("created_at", { ascending: false }).limit(2000);
  if (error) throw new Error(`social posts: ${error.message}`);
  return (data ?? []) as Pick<SocialPost, "kind" | "ref_slug" | "status" | "created_at">[];
}

/**
 * The next post of each kind: the newest recipe or guide not posted yet, or the next product in
 * catalogue order. To keep the feed varied it avoids the ingredient of the last post of that kind.
 */
export async function nextDrafts(): Promise<Record<SocialKind, SocialDraft | null>> {
  const [catalog, recipes, guides, past] = await Promise.all([getCatalog(), getRecipes(), getGuides(), history()]);
  const used = new Set(past.map((p) => `${p.kind}:${p.ref_slug}`));
  const last = (kind: SocialKind) => past.find((p) => p.kind === kind && p.status !== "skipped")?.ref_slug;
  const overlap = (a: string[], b: string[] | undefined) => Boolean(b && a.some((x) => b.includes(x)));

  const lastRecipe = recipes.find((r) => r.slug === last("recipe"))?.product_slugs;
  const freshRecipes = recipes.filter((r) => r.image_path && !used.has(`recipe:${r.slug}`));
  const recipe = freshRecipes.find((r) => !overlap(r.product_slugs, lastRecipe)) ?? freshRecipes[0];

  const lastGuide = guides.find((g) => g.slug === last("guide"))?.product_slugs;
  const freshGuides = guides.filter((g) => g.image_path && !used.has(`guide:${g.slug}`));
  const guide = freshGuides.find((g) => !overlap(g.product_slugs, lastGuide)) ?? freshGuides[0];

  const lastLine = catalog.products.find((p) => p.slug === last("product"))?.category_id;
  const freshProducts = catalog.products.filter((p) => p.images[0]?.path && !used.has(`product:${p.slug}`)).sort((a, b) => Number(b.is_featured) - Number(a.is_featured));
  const product = freshProducts.find((p) => p.category_id !== lastLine) ?? freshProducts[0];

  return {
    recipe: recipe ? recipeDraft(recipe, recipes, catalog) : null,
    product: product ? productDraft(product, recipes, catalog) : null,
    guide: guide ? guideDraft(guide, recipes, catalog) : null,
  };
}

/** The next few posting days, for the admin page. */
export function upcomingDays(count = 4): { date: string; kind: SocialKind }[] {
  const out: { date: string; kind: SocialKind }[] = [];
  for (let i = 0; out.length < count && i < 14; i++) {
    const d = new Date(Date.now() + MYT + i * 86400_000);
    const kind = WEEK[d.getUTCDay()];
    if (kind) out.push({ date: d.toISOString().slice(0, 10), kind });
  }
  return out;
}

async function usableAccounts(): Promise<BridgeAccount[]> {
  return (await listAccounts()).filter((a) => !a.needs_reconnect);
}

/** Sends a row to every account that has not received it yet, then waits a little for the outcome. */
async function send(post: SocialPost, accounts: BridgeAccount[]): Promise<{ ok: boolean; message: string }> {
  const db = adminClient();
  const done = post.results.filter((r) => r.success === true);
  const targets = accounts.filter((a) => !done.some((r) => r.account_id === a.id));
  if (!targets.length) {
    await db.from("social_posts").update({ status: "posted", error: null }).eq("id", post.id);
    return { ok: true, message: "Already posted to every connected account." };
  }
  try {
    const image = mediaUrl(post.image_path);
    if (!image) throw new Error("The post has no image");
    const ai = post.ai_image ? { is_ai_generated: true } : {};
    const bridgeId = await createPost({
      caption: post.captions.facebook,
      accountIds: targets.map((a) => a.id),
      mediaUrls: [image],
      platform: { facebook: { caption: post.captions.facebook, ...ai }, instagram: { caption: post.captions.instagram, ...ai } },
    });
    const waiting: SocialResult[] = targets.map((a) => ({ account_id: a.id, platform: a.platform, username: a.username, success: null, url: null, error: null }));
    const { error } = await db
      .from("social_posts")
      .update({ status: "sent", bridge_post_id: bridgeId, results: [...done, ...waiting], error: null })
      .eq("id", post.id);
    if (error) throw new Error(`Sent, but could not be saved: ${error.message}`);
  } catch (e) {
    await db.from("social_posts").update({ status: "failed", error: message(e) }).eq("id", post.id);
    return { ok: false, message: message(e) };
  }
  // Facebook and Instagram usually answer within half a minute; the later check picks up the rest.
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const status = await collectOne(post.id).catch(() => "sent" as const);
    if (status === "posted") return { ok: true, message: `Posted “${post.title}”.` };
    if (status === "failed") return { ok: false, message: `“${post.title}” did not reach every account. The list below shows which one failed and why.` };
  }
  return { ok: true, message: `“${post.title}” was sent. Facebook and Instagram are still processing it.` };
}

/** Reads the outcome of one sent post from Post Bridge. Returns the row's status afterwards. */
async function collectOne(id: string): Promise<SocialStatus> {
  const db = adminClient();
  const { data } = await db.from("social_posts").select(SOCIAL_COLUMNS).eq("id", id).maybeSingle();
  const post = data as SocialPost | null;
  if (!post) return "failed";
  if (post.status !== "sent" || !post.bridge_post_id) return post.status;

  const fresh = await postResults(post.bridge_post_id);
  const results = post.results.map((r): SocialResult => {
    if (r.success === true) return r;
    const got = fresh.find((f) => f.social_account_id === r.account_id);
    if (!got) return r;
    const error = got.success ? null : reason(got.error);
    return { ...r, success: got.success, url: got.platform_data?.url ?? null, username: got.platform_data?.username || r.username, error };
  });
  const waiting = results.some((r) => r.success === null);
  // Nothing back after two hours: stop waiting and show it as failed, so it can be sent again.
  const timedOut = waiting && Date.now() - new Date(post.updated_at).getTime() > 2 * 3600_000;
  if (waiting && !timedOut) {
    // Only when something changed: every write moves updated_at, which the two-hour limit is counted from.
    if (JSON.stringify(results) !== JSON.stringify(post.results)) await db.from("social_posts").update({ results }).eq("id", id);
    return "sent";
  }
  const final = results.map((r): SocialResult => (r.success === null ? { ...r, success: false, error: "No answer from Post Bridge" } : r));
  const failed = final.filter((r) => !r.success);
  const status: SocialStatus = failed.length ? "failed" : "posted";
  await db
    .from("social_posts")
    .update({
      status,
      results: final,
      error: failed.length ? failed.map((r) => `${r.platform}: ${r.error}`).join(" · ").slice(0, 500) : null,
      posted_at: final.some((r) => r.success) ? (post.posted_at ?? new Date().toISOString()) : null,
    })
    .eq("id", id);
  return status;
}

/** Checks every post that is still waiting for an answer. Rows stuck before sending are marked failed. */
export async function collectPending(): Promise<{ checked: number; posted: number; failed: number }> {
  const db = adminClient();
  const out = { checked: 0, posted: 0, failed: 0 };
  if (!bridgeConfigured()) return out;
  const stuck = new Date(Date.now() - 10 * 60_000).toISOString();
  await db.from("social_posts").update({ status: "failed", error: "Stopped before it was sent" }).eq("status", "sending").lt("updated_at", stuck);
  const { data } = await db.from("social_posts").select("id").eq("status", "sent").limit(20);
  for (const row of data ?? []) {
    out.checked++;
    const status = await collectOne(row.id).catch(() => "sent" as const);
    if (status === "posted") out.posted++;
    if (status === "failed") out.failed++;
  }
  return out;
}

/**
 * Makes and sends one post. From the daily cron it follows WEEK, posts at most once a day and
 * respects the on/off switch; `kind` (the "post now" buttons) skips all three.
 */
export async function runSocialPost(opts: { kind?: SocialKind } = {}): Promise<{ ok: boolean; message: string }> {
  if (!bridgeConfigured()) return { ok: false, message: "Post Bridge is not connected yet: POST_BRIDGE_API_KEY is missing." };
  const db = adminClient();
  let kind = opts.kind;
  if (!kind) {
    if (!(await getSocialEnabled())) return { ok: true, message: "Social posting is paused." };
    kind = WEEK[mytDay()];
    if (!kind) return { ok: true, message: "No post is planned for today." };
    const today = (await history()).some((p) => p.status !== "skipped" && mytDate(p.created_at) === mytDate());
    if (today) return { ok: true, message: "Today's post has already been made." };
  }

  let accounts: BridgeAccount[];
  try {
    accounts = await usableAccounts();
  } catch (e) {
    return { ok: false, message: message(e) };
  }
  if (!accounts.length) return { ok: false, message: "No Facebook Page or Instagram account is connected in Post Bridge (or it needs reconnecting)." };

  const drafts = await nextDrafts();
  // If today's kind has run out (e.g. every product has had its turn), post another kind instead.
  const draft = [kind, ...KINDS].map((k) => drafts[k]).find(Boolean);
  if (!draft) return { ok: true, message: "Everything on the website has already been posted." };

  let image: string;
  try {
    image = await makeSocialImage(draft.image, `${draft.kind}-${draft.refSlug}`, draft.contain);
  } catch (e) {
    return { ok: false, message: `Could not prepare the photo for “${draft.title}”: ${message(e)}` };
  }
  const { data, error } = await db
    .from("social_posts")
    .insert({ kind: draft.kind, ref_slug: draft.refSlug, title: draft.title, captions: draft.captions, image_path: image, ai_image: draft.aiImage, status: "sending" })
    .select(SOCIAL_COLUMNS)
    .single();
  // The unique (kind, ref_slug) rule makes a second run at the same moment stop here.
  if (error) return { ok: false, message: /duplicate|unique/i.test(error.message) ? `“${draft.title}” has already been posted.` : error.message };
  return send(data as SocialPost, accounts);
}

/** Sends a failed post again, only to the accounts that did not get it. */
export async function retrySocialPost(id: string): Promise<{ ok: boolean; message: string }> {
  if (!bridgeConfigured()) return { ok: false, message: "Post Bridge is not connected yet: POST_BRIDGE_API_KEY is missing." };
  const db = adminClient();
  const { data } = await db.from("social_posts").update({ status: "sending", error: null }).eq("id", id).eq("status", "failed").select(SOCIAL_COLUMNS).maybeSingle();
  if (!data) return { ok: false, message: "That post is not waiting to be sent again." };
  const accounts = await usableAccounts().catch(() => [] as BridgeAccount[]);
  if (!accounts.length) {
    await db.from("social_posts").update({ status: "failed", error: "No connected account" }).eq("id", id);
    return { ok: false, message: "No Facebook Page or Instagram account is connected in Post Bridge (or it needs reconnecting)." };
  }
  return send(data as SocialPost, accounts);
}

/** Marks the next post of a kind as "never post this one", so the following one takes its place. */
export async function skipSocial(kind: SocialKind, refSlug: string): Promise<{ ok: boolean; message: string }> {
  const draft = (await nextDrafts())[kind];
  if (!draft || draft.refSlug !== refSlug) return { ok: false, message: "That is no longer the next post." };
  const { error } = await adminClient()
    .from("social_posts")
    .insert({ kind, ref_slug: refSlug, title: draft.title, captions: draft.captions, image_path: draft.image, ai_image: draft.aiImage, status: "skipped" });
  if (error) return { ok: false, message: error.message };
  return { ok: true, message: `Skipped “${draft.title}”. The next one takes its place.` };
}
