import { CalendarClock, CheckCircle2, ExternalLink, ListTodo, PlugZap, ShieldCheck } from "lucide-react";
import { adminSocialEnabled, adminSocialPosts } from "@/lib/admin/queries";
import { mediaUrl } from "@/lib/media";
import { publisherAccounts, publisherName, type PublisherAccount } from "@/lib/social/publisher";
import { KINDS, nextDrafts, upcomingDays } from "@/lib/social/pipeline";
import { AdminHeader, Badge, Card, CardHeader, EmptyState, Thumb, type Tone } from "@/components/admin/ui";
import { CheckResults, NextActions, PostActions, SocialToggle } from "./social-controls";

export const metadata = { title: "Social posts" };
/** "Post now" makes the picture and waits for Facebook and Instagram inside the server action. */
export const maxDuration = 120;

const STATUS: Record<string, { label: string; tone: Tone }> = {
  sending: { label: "Sending", tone: "amber" },
  sent: { label: "Processing", tone: "amber" },
  posted: { label: "Posted", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  skipped: { label: "Skipped", tone: "neutral" },
};
const KIND = {
  recipe: { label: "Recipe", chip: "bg-orange-50 text-orange-700" },
  product: { label: "Product", chip: "bg-emerald-50 text-emerald-700" },
  guide: { label: "Guide", chip: "bg-sky-50 text-sky-700" },
} as const;
const PLATFORM: Record<string, string> = { facebook: "Facebook", instagram: "Instagram" };
const fmt = (iso: string) => new Date(iso).toLocaleString("en-MY", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" });
const day = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-MY", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

const daysAgo = (n: number) => Date.now() - n * 86400_000;

export default async function SocialAdmin() {
  const service = publisherName();
  const [enabled, posts, drafts, accountsResult] = await Promise.all([
    adminSocialEnabled(),
    adminSocialPosts(),
    nextDrafts(),
    service ? publisherAccounts().then((accounts) => ({ accounts, error: null as string | null })).catch((e: unknown) => ({ accounts: [] as PublisherAccount[], error: e instanceof Error ? e.message : String(e) })) : null,
  ]);
  const accounts = accountsResult?.accounts ?? [];
  const working = accounts.filter((a) => !a.needs_reconnect);
  const ready = working.length > 0;
  const missing = (["facebook", "instagram"] as const).filter((p) => !working.some((a) => a.platform === p));

  const days = upcomingDays(4);
  const coming = KINDS.map((kind) => ({ kind, draft: drafts[kind], date: days.find((d) => d.kind === kind)?.date })).filter((x) => x.draft && x.date).sort((a, b) => a.date!.localeCompare(b.date!));
  const history = posts.filter((p) => p.status !== "skipped");
  const skipped = posts.filter((p) => p.status === "skipped");
  const monthAgo = daysAgo(30);

  const tiles = [
    { label: "Posted, last 30 days", value: String(posts.filter((p) => p.status === "posted" && new Date(p.created_at).getTime() > monthAgo).length), icon: CheckCircle2 },
    { label: "Posted in total", value: String(posts.filter((p) => p.status === "posted").length), icon: ListTodo },
    { label: "Next post", value: enabled && ready && days[0] ? day(days[0].date).split(",")[0] : "—", icon: CalendarClock },
  ];

  return (
    <>
      <AdminHeader
        title="Social posts"
        description="On Monday, Wednesday, Friday and Saturday at about 11am the website posts a recipe, a product or a guide to Facebook and Instagram, in 中文, BM and English, with a link back to the website."
      />

      <div className="mb-4 grid grid-cols-3 gap-2.5 sm:gap-4">
        {tiles.map((t) => (
          <Card key={t.label} className="p-3 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted sm:text-sm">{t.label}</p>
              <t.icon className="hidden size-4 text-muted sm:block" />
            </div>
            <p className="mt-1.5 text-xl font-semibold tracking-tight text-ink tabular-nums sm:mt-3 sm:text-3xl">{t.value}</p>
          </Card>
        ))}
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4 p-4 sm:p-5">
          <SocialToggle enabled={enabled} ready={ready} />
          <CheckResults />
          <p className="flex gap-2.5 rounded-xl border border-line bg-cream p-3 text-xs leading-relaxed text-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <span>
              Posts use only words and photos that are already published on the website, so nothing new is written at posting time. Each recipe, product and guide is posted once.{" "}
              {service === "Post Bridge" ? "Photos made by AI carry Facebook’s and Instagram’s “AI” label; product pack photos do not." : "2ndAds cannot add Facebook’s and Instagram’s “AI” label to AI-made photos yet."}
            </span>
          </p>
        </Card>

        <Card className="p-4 sm:p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            <PlugZap className="size-4 text-muted" /> Connection{service ? ` · ${service}` : ""}
          </p>
          {!service ? (
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
              <li>In 2ndAds (2ndads.my) → Pages, connect the company’s Facebook Page and its Instagram account.</li>
              <li>In 2ndAds → Settings → Advanced → API keys, create a key.</li>
              <li>
                Add it to the website’s hosting (Vercel → Settings → Environment Variables) as <code className="rounded bg-sand px-1 py-0.5 text-xs text-ink">SECONDADS_API_KEY</code>, then redeploy.
              </li>
              <li>Come back here and switch posting on.</li>
            </ol>
          ) : accountsResult?.error ? (
            <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{service} did not answer: {accountsResult.error}</p>
          ) : (
            <>
              {accounts.length === 0 ? (
                <p className="mt-3 text-sm text-muted">The key works, but no Facebook Page or Instagram account is connected in {service} yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {accounts.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">{PLATFORM[a.platform] ?? a.platform}</span>
                        <span className="block truncate text-xs text-muted">{a.username}</span>
                      </span>
                      <Badge tone={a.needs_reconnect ? "red" : "green"}>{a.needs_reconnect ? `Reconnect in ${service}` : "Connected"}</Badge>
                    </li>
                  ))}
                </ul>
              )}
              {missing.length > 0 && accounts.length > 0 && (
                <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Not connected: {missing.map((p) => PLATFORM[p]).join(" and ")}. Posts go only to the connected accounts.</p>
              )}
            </>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        <Card className="overflow-hidden">
          <CardHeader title="Coming up" count={coming.length} />
          {coming.length === 0 ? (
            <EmptyState>Everything on the website has already been posted.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {coming.map(({ kind, draft, date }) => (
                <li key={kind} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
                  <Thumb src={mediaUrl(draft!.image)} contain={draft!.contain} />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                        <span className={`rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide ${KIND[kind].chip}`}>{KIND[kind].label}</span>
                        {draft!.title}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">{enabled && ready ? `Goes out ${day(date!)}, about 11am` : `Planned for ${day(date!)} once posting is on`}</p>
                    </div>
                    <details className="group">
                      <summary className="cursor-pointer text-xs font-medium text-ink underline-offset-2 hover:underline">See the caption</summary>
                      <p className="mt-2 whitespace-pre-line break-words rounded-xl border border-line bg-cream p-3 text-xs leading-relaxed text-ink">{draft!.captions.facebook}</p>
                    </details>
                    <NextActions kind={kind} slug={draft!.refSlug} ready={ready} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Posted" count={history.length} />
          {history.length === 0 ? (
            <EmptyState>Nothing has been posted yet.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {history.slice(0, 80).map((p) => {
                // Failed on one account but out on another: say so, since part of it is live.
                const partly = p.status === "failed" && p.results.some((r) => r.success);
                const s = partly ? { label: "Partly posted", tone: "amber" as Tone } : (STATUS[p.status] ?? STATUS.failed);
                return (
                  <li key={p.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                    <Thumb src={mediaUrl(p.image_path)} />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                        <span className={`rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide ${KIND[p.kind].chip}`}>{KIND[p.kind].label}</span>
                        {p.title}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                        <span>{fmt(p.posted_at ?? p.created_at)}</span>
                        {p.results.map((r) =>
                          r.success && r.url ? (
                            <a key={r.account_id} href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ink underline-offset-2 hover:underline">
                              {PLATFORM[r.platform] ?? r.platform} <ExternalLink className="size-3" />
                            </a>
                          ) : (
                            <span key={r.account_id}>
                              {PLATFORM[r.platform] ?? r.platform}: {r.success ? "posted" : r.success === null ? "processing" : "failed"}
                            </span>
                          ),
                        )}
                      </p>
                      {p.error && p.status === "failed" && <p className="mt-1.5 line-clamp-3 rounded-lg bg-red-50 px-2.5 py-1.5 text-xs text-red-700">{p.error}</p>}
                    </div>
                    <span className="hidden sm:block">
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </span>
                    <PostActions id={p.id} status={p.status} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {skipped.length > 0 && (
          <Card className="overflow-hidden">
            <CardHeader title="Skipped (will not be posted)" count={skipped.length} />
            <ul className="divide-y divide-line">
              {skipped.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <span className={`rounded-md px-1.5 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide ${KIND[p.kind].chip}`}>{KIND[p.kind].label}</span>
                  <p className="min-w-0 flex-1 truncate text-sm text-ink">{p.title}</p>
                  <PostActions id={p.id} status={p.status} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
