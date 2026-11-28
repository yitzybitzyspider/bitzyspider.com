// hq-push edge function. Called only by the database trigger (migration 0010) with a shared secret,
// so deploy with --no-verify-jwt. Secrets: HQ_PUSH_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT as function secrets; the ntfy topic stays in Vault and is read through hq_push_config().
import { handle, type Deps, type LogRow, type Sub } from "./push.ts";

const url = Deno.env.get("SUPABASE_URL")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const rest = (path: string, init: RequestInit = {}) => fetch(url + "/rest/v1/" + path, {
  ...init, headers: { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json", ...(init.headers ?? {}) },
});
const must = async (r: Response) => { if (!r.ok) throw new Error("rest " + r.status); return r; };

const deps: Deps = {
  fetch,
  store: {
    subscriptions: async () => (await (await must(await rest("push_subscriptions?select=id,endpoint,p256dh,auth"))).json()) as Sub[],
    deleteSubscription: async (id: number) => { await must(await rest("push_subscriptions?id=eq." + id, { method: "DELETE" })); },
    log: async (row: LogRow) => { await must(await rest("push_log", { method: "POST", body: JSON.stringify(row), headers: { Prefer: "return=minimal" } })); },
    ntfyTopic: async () => ((await (await must(await rest("rpc/hq_push_config", { method: "POST", body: "{}" }))).json()) as { ntfy_topic: string | null }).ntfy_topic,
  },
  secret: Deno.env.get("HQ_PUSH_SECRET") ?? "",
  publicKey: Deno.env.get("VAPID_PUBLIC_KEY") ?? "",
  privateKey: Deno.env.get("VAPID_PRIVATE_KEY") ?? "",
  subject: Deno.env.get("VAPID_SUBJECT") ?? "https://bitzyspider.com/hq/",
};
Deno.serve(req => handle(req, deps));
