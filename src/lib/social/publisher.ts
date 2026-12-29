import "server-only";
import { createPost, bridgeConfigured, listAccounts, postResults } from "./postbridge";
import { listSecondAdsAccounts, postToSecondAds, secondAdsConfigured, secondAdsOutcome, type SecondAdsSent } from "./secondads";

/**
 * The service that holds the Facebook and Instagram connections and does the publishing.
 *   2ndAds       the company's own platform (secondads.ts): used when SECONDADS_API_KEY is set
 *   Post Bridge  a paid posting service (postbridge.ts): used when only POST_BRIDGE_API_KEY is set
 * SOCIAL_PUBLISHER=postbridge or =2ndads picks one when both keys are present.
 * The pipeline talks only to this file, so it does not know which one is in use.
 */
export type PublisherName = "2ndAds" | "Post Bridge";
export type PublisherAccount = { id: string; platform: string; username: string; needs_reconnect: boolean };
/** A finished attempt on one account. Accounts still being processed are simply absent. */
export type PublisherResult = { accountId: string; success: boolean; url: string | null; username: string | null; error: string | null };
export type PublisherPost = {
  /** The same value for a repeat of the same send, so a repeated call cannot post twice. */
  key: string;
  imageUrl: string;
  captions: { facebook: string; instagram: string };
  /** The photo is AI-generated. Post Bridge sets Facebook's and Instagram's AI label; 2ndAds cannot yet. */
  aiImage: boolean;
  accounts: PublisherAccount[];
};

const REF_2NDADS = "2ndads:";

export function publisherName(): PublisherName | null {
  const want = (process.env.SOCIAL_PUBLISHER || "").toLowerCase();
  if (want === "postbridge" && bridgeConfigured()) return "Post Bridge";
  if (want === "2ndads" && secondAdsConfigured()) return "2ndAds";
  if (secondAdsConfigured()) return "2ndAds";
  if (bridgeConfigured()) return "Post Bridge";
  return null;
}

/** Why nothing can be posted, for messages. */
export const NO_PUBLISHER = "No posting service is connected yet: SECONDADS_API_KEY (or POST_BRIDGE_API_KEY) is missing.";

/** Connected Facebook and Instagram accounts, including any that need reconnecting. */
export async function publisherAccounts(): Promise<PublisherAccount[]> {
  const name = publisherName();
  if (name === "2ndAds") return (await listSecondAdsAccounts()).map((a) => ({ ...a, needs_reconnect: false }));
  if (name === "Post Bridge") return (await listAccounts()).map((a) => ({ id: String(a.id), platform: a.platform, username: a.username, needs_reconnect: a.needs_reconnect }));
  throw new Error(NO_PUBLISHER);
}

/** Publishes now. Returns a reference to pass to publisherResults. */
export async function publish(post: PublisherPost): Promise<string> {
  const name = publisherName();
  if (name === "2ndAds") {
    const sent: SecondAdsSent[] = [];
    // One call per account: each platform has its own caption, and one refusal must not stop the other.
    for (const a of post.accounts) {
      const caption = a.platform === "instagram" ? post.captions.instagram : post.captions.facebook;
      sent.push(await postToSecondAds({ accountId: a.id, platform: a.platform, caption, imageUrl: post.imageUrl, idempotencyKey: `${post.key}:${a.id}` }));
    }
    return REF_2NDADS + JSON.stringify(sent);
  }
  if (name === "Post Bridge") {
    const ai = post.aiImage ? { is_ai_generated: true } : {};
    return createPost({
      caption: post.captions.facebook,
      accountIds: post.accounts.map((a) => Number(a.id)),
      mediaUrls: [post.imageUrl],
      platform: { facebook: { caption: post.captions.facebook, ...ai }, instagram: { caption: post.captions.instagram, ...ai } },
    });
  }
  throw new Error(NO_PUBLISHER);
}

/** Post Bridge reports a platform's refusal as text or as an object with a message. */
function reason(error: unknown): string {
  if (typeof error === "string" && error) return error.slice(0, 400);
  const inner = (error as { message?: unknown } | null)?.message;
  if (typeof inner === "string" && inner) return inner.slice(0, 400);
  return error ? JSON.stringify(error).slice(0, 400) : "Rejected by the platform";
}

/**
 * Outcomes so far for a reference from publish(). The reference says which service made it, so a
 * post sent before a switch of service is still read from the service that has it.
 */
export async function publisherResults(ref: string): Promise<PublisherResult[]> {
  if (ref.startsWith(REF_2NDADS)) {
    const sent = JSON.parse(ref.slice(REF_2NDADS.length)) as SecondAdsSent[];
    const out: PublisherResult[] = [];
    for (const s of sent) {
      if (!s.postId) {
        out.push({ accountId: s.accountId, success: false, url: null, username: null, error: (s.error || "2ndAds refused the post").slice(0, 400) });
        continue;
      }
      const got = await secondAdsOutcome(s.postId);
      if (got) out.push({ accountId: s.accountId, success: got.success, url: got.url, username: null, error: got.error ? got.error.slice(0, 400) : null });
    }
    return out;
  }
  return (await postResults(ref)).map((r) => ({
    accountId: String(r.social_account_id),
    success: r.success,
    url: r.platform_data?.url ?? null,
    username: r.platform_data?.username ?? null,
    error: r.success ? null : reason(r.error),
  }));
}
