import "server-only";

/**
 * 2ndAds (2ndads.my): the company's own ad platform, used here as the publisher. The Facebook Page
 * and the Instagram account are connected inside 2ndAds; this site only hands it a picture and a
 * caption through its public API (/api/v1, documented at 2ndads.my/docs/api):
 *   GET  /api/v1/accounts        the connected accounts
 *   POST /api/v1/schedule-post   postNow, one account per call (each platform has its own caption)
 *   GET  /api/v1/posts/:id       whether it went out, its link, or the platform's reason
 * Key: SECONDADS_API_KEY (2ndAds → Settings → Advanced → API keys). The 2ndAds account needs a plan
 * that includes Facebook and Instagram posting. Posting costs no 2ndAds credits.
 */
const BASE = (process.env.SECONDADS_API_URL || "https://2ndads.my").replace(/\/$/, "");

export const secondAdsConfigured = () => Boolean(process.env.SECONDADS_API_KEY);

async function call(path: string, init?: { method?: string; body?: unknown; idempotencyKey?: string }): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const key = process.env.SECONDADS_API_KEY;
  if (!key) throw new Error("SECONDADS_API_KEY is not set");
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${key}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    // A Facebook or Instagram publish happens inside the call and can take half a minute.
    signal: AbortSignal.timeout(50_000),
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    /* not JSON: the status code is all there is */
  }
  return { status: res.status, json };
}

const problem = (r: { status: number; json: Record<string, unknown> | null }) => {
  const said = typeof r.json?.error === "string" ? r.json.error : "";
  if (r.status === 401) return "2ndAds did not accept the API key";
  if (r.status === 429) return "2ndAds is rate-limiting this key; try again in a minute";
  return said || `2ndAds answered ${r.status}`;
};

export type SecondAdsAccount = { id: string; platform: string; username: string };

/** Facebook Pages and Instagram accounts connected in 2ndAds. */
export async function listSecondAdsAccounts(): Promise<SecondAdsAccount[]> {
  const r = await call("/accounts");
  if (r.status !== 200) throw new Error(problem(r));
  const accounts = (r.json?.accounts ?? []) as { accountId?: string; platform?: string; displayName?: string }[];
  return accounts
    .filter((a) => a.accountId && (a.platform === "facebook" || a.platform === "instagram"))
    .map((a) => ({ id: String(a.accountId), platform: String(a.platform), username: String(a.displayName ?? a.platform) }));
}

/** What one account's publish call answered: a post to ask about later, or the reason it was refused. */
export type SecondAdsSent = { accountId: string; postId: string | null; error: string | null };

/**
 * Publishes one picture to one account now. Never throws: a refusal or a lost connection is that
 * account's result, so the other account still gets its post.
 * `idempotencyKey` makes a repeat of the same call replay the first answer instead of posting twice.
 */
export async function postToSecondAds(input: { accountId: string; platform: string; caption: string; imageUrl: string; idempotencyKey: string }): Promise<SecondAdsSent> {
  try {
    const r = await call("/schedule-post", {
      method: "POST",
      idempotencyKey: input.idempotencyKey,
      body: {
        mediaUrl: input.imageUrl,
        mediaType: "PHOTO",
        // Hashtags are already in the caption; 2ndAds would add a second "#" to a separate list.
        caption: input.caption,
        postNow: true,
        targets: [{ platform: input.platform, socialAccountId: input.accountId }],
      },
    });
    const first = ((r.json?.results ?? []) as { status?: string; postId?: string; error?: string }[])[0];
    if (first?.status === "posted" && first.postId) return { accountId: input.accountId, postId: first.postId, error: null };
    return { accountId: input.accountId, postId: null, error: first?.error || problem(r) };
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    return { accountId: input.accountId, postId: null, error: timeout ? "2ndAds did not answer in time (the post may still have gone out: check the page before sending again)" : e instanceof Error ? e.message : String(e) };
  }
}

/** The outcome of a post made above, or null while the platform is still working on it. */
export async function secondAdsOutcome(postId: string): Promise<{ success: boolean; url: string | null; error: string | null } | null> {
  const r = await call(`/posts/${encodeURIComponent(postId)}`);
  if (r.status === 404) return { success: false, url: null, error: "2ndAds no longer has this post" };
  if (r.status !== 200) throw new Error(problem(r));
  const status = String(r.json?.status ?? "");
  if (status === "published") return { success: true, url: typeof r.json?.permalinkUrl === "string" ? r.json.permalinkUrl : null, error: null };
  if (status === "failed") return { success: false, url: null, error: typeof r.json?.error === "string" ? r.json.error : "The platform refused the post" };
  return null;
}
