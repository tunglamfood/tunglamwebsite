import "server-only";

/**
 * Post Bridge (post-bridge.com): the service that holds the company's Facebook Page and Instagram
 * connections and publishes to them. API reference: https://api.post-bridge.com/openapi.json
 * Key: POST_BRIDGE_API_KEY (created at post-bridge.com → Dashboard → API keys). Limit: 10 requests a second.
 */
/** POST_BRIDGE_API_URL is only for tests against a stand-in server. */
const API = (process.env.POST_BRIDGE_API_URL || "https://api.post-bridge.com/v1").replace(/\/$/, "");

export const bridgeConfigured = () => Boolean(process.env.POST_BRIDGE_API_KEY);

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const key = process.env.POST_BRIDGE_API_KEY;
  if (!key) throw new Error("POST_BRIDGE_API_KEY is not set");
  const res = await fetch(`${API}${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${key}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON: reported below */
  }
  if (!res.ok) {
    const e = (json as { error?: unknown; message?: unknown } | null) ?? {};
    const detail = Array.isArray(e.error) ? e.error.join("; ") : typeof e.error === "string" ? e.error : typeof e.message === "string" ? e.message : text.slice(0, 200);
    throw new Error(`Post Bridge ${res.status}: ${detail || "request failed"}`);
  }
  return json as T;
}

export type BridgeAccount = { id: number; platform: string; username: string; needs_reconnect: boolean };

/** The platforms this site posts to. */
export const PLATFORMS = ["facebook", "instagram"] as const;

/** Connected Facebook and Instagram accounts (including any that need reconnecting). */
export async function listAccounts(): Promise<BridgeAccount[]> {
  const q = new URLSearchParams({ limit: "50" });
  for (const p of PLATFORMS) q.append("platform", p);
  const res = await call<{ data?: BridgeAccount[] }>(`/social-accounts?${q}`);
  return (res.data ?? []).filter((a) => (PLATFORMS as readonly string[]).includes(a.platform));
}

export type BridgePostInput = {
  /** Default caption; per-platform captions go in `platform`. */
  caption: string;
  accountIds: number[];
  /** Public image URLs (JPEG). */
  mediaUrls: string[];
  platform: Partial<Record<(typeof PLATFORMS)[number], { caption?: string; is_ai_generated?: boolean }>>;
};

/** Publishes now (no `scheduled_at`). Returns Post Bridge's post id. */
export async function createPost(input: BridgePostInput): Promise<string> {
  const res = await call<{ id?: string | number }>("/posts", {
    method: "POST",
    body: { caption: input.caption, social_accounts: input.accountIds, media_urls: input.mediaUrls, platform_configurations: input.platform },
  });
  if (res.id === undefined || res.id === null) throw new Error("Post Bridge returned no post id");
  return String(res.id);
}

export type BridgeResult = { social_account_id: number; success: boolean; error: unknown; platform_data: { url?: string | null; username?: string | null } | null };

/** One result per target account, present once that account's publish attempt has finished. */
export async function postResults(postId: string): Promise<BridgeResult[]> {
  const q = new URLSearchParams({ limit: "50" });
  q.append("post_id", postId);
  const res = await call<{ data?: BridgeResult[] }>(`/post-results?${q}`);
  return res.data ?? [];
}
