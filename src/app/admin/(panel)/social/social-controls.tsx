"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, RotateCcw, Send, SkipForward, Trash2 } from "lucide-react";
import { checkSocialResults, deleteSocialPost, retrySocial, runSocialNow, setSocialEnabled, skipSocialPost, type ActionResult } from "@/lib/admin/actions";
import { Toggle } from "@/components/admin/fields";
import { btnClass, iconBtnClass } from "@/components/admin/ui";

type Kind = "recipe" | "product" | "guide";

function useAction() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
      router.refresh();
    });
  const note = msg && <p className={msg.ok ? "animate-fade-in rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700" : "animate-fade-in rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"}>{msg.text}</p>;
  return { pending, run, note };
}

export function SocialToggle({ enabled, ready }: { enabled: boolean; ready: boolean }) {
  const { pending, run, note } = useAction();
  const description = !enabled ? "Paused — nothing is posted" : ready ? "On — Monday, Wednesday, Friday and Saturday at about 11am" : "On, but nothing can be posted until the posting service is connected";
  return (
    <div className="space-y-2">
      <Toggle label="Post to Facebook and Instagram automatically" description={description} checked={enabled} onChange={(x) => !pending && run(() => setSocialEnabled(x))} />
      {note}
    </div>
  );
}

export function CheckResults() {
  const { pending, run, note } = useAction();
  return (
    <div className="space-y-2">
      <button type="button" disabled={pending} onClick={() => run(checkSocialResults)} className={btnClass("secondary")}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Check results now
      </button>
      {note}
    </div>
  );
}

/** Buttons under a "coming up" post: send it now, or skip it for good. */
export function NextActions({ kind, slug, ready }: { kind: Kind; slug: string; ready: boolean }) {
  const { pending, run, note } = useAction();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || !ready}
          title={ready ? undefined : "Connect the posting service first"}
          onClick={() => window.confirm("Post this to Facebook and Instagram now?") && run(() => runSocialNow(kind))}
          className={btnClass("primary", "sm")}
        >
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Post now
        </button>
        <button type="button" disabled={pending} onClick={() => run(() => skipSocialPost(kind, slug))} className={btnClass("secondary", "sm")}>
          <SkipForward className="size-3.5" /> Skip this one
        </button>
      </div>
      {pending && <p className="text-xs text-muted">Sending takes up to a minute. Keep this page open.</p>}
      {note}
    </div>
  );
}

export function PostActions({ id, status }: { id: string; status: string }) {
  const { pending, run, note } = useAction();
  if (status === "sending") return null;
  const posted = status === "posted" || status === "sent";
  return (
    <span className="flex flex-col items-end gap-1">
      <span className="flex gap-1">
        {status === "failed" && (
          <button type="button" title="Send again (only to the accounts that did not get it)" disabled={pending} onClick={() => run(() => retrySocial(id))} className={iconBtnClass}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
          </button>
        )}
        <button
          type="button"
          title={posted ? "Remove from this list (the post stays on Facebook and Instagram)" : "Remove (it may then be posted on a later day)"}
          disabled={pending}
          onClick={() => (!posted || window.confirm("Remove this from the list? It stays on Facebook and Instagram, and the same item may be posted again later.")) && run(() => deleteSocialPost(id))}
          className={`${iconBtnClass} hover:!bg-red-50 hover:!text-red-600`}
        >
          <Trash2 className="size-3.5" />
        </button>
      </span>
      {note}
    </span>
  );
}
