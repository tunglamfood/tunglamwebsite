import { collectPending, runSocialPost } from "@/lib/social/pipeline";

/**
 * Facebook + Instagram posts, called by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`.
 *   (no query)  11:00 MYT: makes today's post if the weekly plan has one (src/lib/social/pipeline.ts → WEEK)
 *   ?check=1    12:00 MYT: only reads back whether earlier posts went out
 */
export const maxDuration = 120;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const checked = await collectPending().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  if (new URL(request.url).searchParams.has("check")) return Response.json({ ok: true, checked });

  const result = await runSocialPost().catch((e) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
  console.log(`[social] ${result.message}`);
  return Response.json({ ...result, checked });
}
