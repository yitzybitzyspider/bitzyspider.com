// hq-push edge function, no network: deno test supabase/functions/hq-push
// A fake push service and a fake ntfy stand in for the real ones; a fake store stands in for the database.
// Web push is checked end to end: the test decrypts each payload as the phone would (RFC 8291) and
// verifies the VAPID token's signature with the public key.
import { handle, MESSAGES, type Deps, type Sub } from "./push.ts";

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const eq = (a: unknown, b: unknown, msg: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg + ": " + JSON.stringify(a) + " vs " + JSON.stringify(b)); };

async function vapidKeys() {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", k.privateKey);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
  return { publicKey: b64u(pub), privateKey: jwk.d!, verifyKey: k.publicKey };
}
async function phone(endpoint: string) {   // a browser's push subscription, keys kept for decrypting
  const k = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { sub: { id: 0, endpoint, p256dh: b64u(pub), auth: b64u(auth) } as Sub, priv: k.privateKey, pub, auth };
}
async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, len: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, len * 8));
}
async function decrypt(p: Awaited<ReturnType<typeof phone>>, body: Uint8Array<ArrayBuffer>) {
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, p.priv, 256));
  const te = new TextEncoder();
  const ikm = await hkdf(p.auth, shared, new Uint8Array([...te.encode("WebPush: info\0"), ...p.pub, ...asPub]), 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, k, ct));
  let end = plain.length - 1; while (plain[end] === 0) end--;
  if (plain[end] !== 2) throw new Error("bad padding delimiter");
  return JSON.parse(new TextDecoder().decode(plain.slice(0, end)));
}

type Call = { url: string; headers: Record<string, string>; body: Uint8Array | string };
function world(subs: Sub[], opts: { status?: Record<string, number>; topic?: string | null; hang?: boolean } = {}) {
  const calls: Call[] = [], log: { card_key: string; channel: string; status: string; detail?: string }[] = [], deleted: number[] = [];
  let id = 1; subs.forEach(s => s.id = id++);
  const fetchFn = async (url: string, init: RequestInit = {}) => {
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const body = init.body instanceof Uint8Array ? init.body : String(init.body ?? "");
    calls.push({ url, headers, body });
    if (opts.hang && url.startsWith("https://push.test")) {
      return await new Promise<Response>((_, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("timed out", "AbortError"))));
    }
    return new Response("", { status: opts.status?.[url] ?? 201 });
  };
  return { calls, log, deleted, deps: {
    fetch: fetchFn as typeof fetch,
    store: {
      subscriptions: async () => subs.filter(s => !deleted.includes(s.id)),
      deleteSubscription: async (sid: number) => { deleted.push(sid); },
      log: async (r: { card_key: string; channel: string; status: string; detail?: string }) => { log.push(r); },
      ntfyTopic: async () => opts.topic === undefined ? "topic_TEST" : opts.topic,
    },
    timeoutMs: 50,
  } };
}
const req = (body: unknown, secret = "s3cret") => new Request("https://fn.test/hq-push", { method: "POST", headers: { "x-hq-push-secret": secret, "content-type": "application/json" }, body: JSON.stringify(body) });

Deno.test("sends_webpush_to_all_subs", async () => {
  const v = await vapidKeys(), a = await phone("https://push.test/a"), b = await phone("https://push.test/b");
  const w = world([a.sub, b.sub]);
  const res = await handle(req({ card_key: "plan:2026-11-28", event: "plan" }), { ...w.deps, ...v, secret: "s3cret", subject: "mailto:hq@test.invalid" } as Deps);
  eq(res.status, 200, "status");
  const pushes = w.calls.filter(c => c.url.startsWith("https://push.test"));
  eq(pushes.map(c => c.url), ["https://push.test/a", "https://push.test/b"], "one push per subscription");
  for (const c of pushes) {
    eq(c.headers["content-encoding"], "aes128gcm", "encoding");
    eq(!!c.headers["ttl"], true, "ttl");
    const m = /^vapid t=([^,]+), k=(.+)$/.exec(c.headers["authorization"]);
    if (!m) throw new Error("no vapid header: " + c.headers["authorization"]);
    eq(m[2], v.publicKey, "vapid k is the public key");
    const [h, p, s] = m[1].split(".");
    const claims = JSON.parse(new TextDecoder().decode(unb64u(p)));
    eq(claims.aud, "https://push.test", "aud is the push origin");
    eq(claims.sub, "mailto:hq@test.invalid", "sub");
    if (claims.exp > Date.now() / 1000 + 24 * 3600) throw new Error("exp over 24h");
    const okSig = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, v.verifyKey, unb64u(s), new TextEncoder().encode(h + "." + p));
    eq(okSig, true, "vapid signature verifies");
  }
  eq(await decrypt(a, pushes[0].body as Uint8Array<ArrayBuffer>), { title: "HQ", body: MESSAGES.plan, url: "/hq/" }, "phone a decrypts the message");
  eq(await decrypt(b, pushes[1].body as Uint8Array<ArrayBuffer>), { title: "HQ", body: MESSAGES.plan, url: "/hq/" }, "phone b decrypts the message");
  eq(w.calls.some(c => c.url.includes("ntfy")), false, "no ntfy when web push worked");
  eq(w.log.map(l => [l.channel, l.status]), [["webpush", "sent"], ["webpush", "sent"]], "log");
});

Deno.test("gone_subscription_deleted", async () => {
  const v = await vapidKeys(), a = await phone("https://push.test/a"), b = await phone("https://push.test/b");
  const w = world([a.sub, b.sub], { status: { "https://push.test/a": 410, "https://push.test/b": 404 } });
  await handle(req({ card_key: "warden:stale:x", event: "warden" }), { ...w.deps, ...v, secret: "s3cret", subject: "mailto:x@test.invalid" } as Deps);
  eq(w.deleted, [a.sub.id, b.sub.id], "both gone subscriptions deleted");
  eq(w.calls.filter(c => c.url.startsWith("https://ntfy.sh/")).length, 1, "ntfy still sent when none remain");
  eq(w.log.map(l => [l.channel, l.status]), [["webpush", "gone"], ["webpush", "gone"], ["ntfy", "sent"]], "log");
});

Deno.test("falls_back_to_ntfy", async () => {
  const v = await vapidKeys(), a = await phone("https://push.test/a");
  for (const [subs, opts, label] of [[[], {}, "no subscriptions"], [[a.sub], { status: { "https://push.test/a": 500 } }, "push 500"], [[a.sub], { hang: true }, "push times out"]] as const) {
    const w = world([...subs] as Sub[], opts as never);
    const res = await handle(req({ card_key: "plan:x", event: "plan" }), { ...w.deps, ...v, secret: "s3cret", subject: "mailto:x@test.invalid" } as Deps);
    eq(res.status, 200, label + " status");
    const n = w.calls.filter(c => c.url === "https://ntfy.sh/topic_TEST");
    eq(n.length, 1, label + ": one ntfy post");
    eq(n[0].body, MESSAGES.plan, label + ": ntfy body is the exact message");
    eq(n[0].headers["click"], "https://bitzyspider.com/hq/", label + ": ntfy opens /hq");
    eq(w.deleted, [], label + ": nothing deleted");
    eq(w.log.at(-1), { card_key: "plan:x", channel: "ntfy", status: "sent" }, label + ": ntfy logged");
    if (subs.length) eq(w.log[0].status, "error", label + ": push failure logged");
  }
});

Deno.test("missing_ntfy_secret_logged", async () => {
  const v = await vapidKeys(), a = await phone("https://push.test/a");
  const w = world([a.sub], { topic: null, status: { "https://push.test/a": 500 } });
  const res = await handle(req({ card_key: "plan:x", event: "plan" }), { ...w.deps, ...v, secret: "s3cret", subject: "mailto:x@test.invalid" } as Deps);
  eq(res.status, 200, "no crash");
  eq(w.calls.filter(c => c.url.startsWith("https://push.test")).length, 1, "web push still attempted");
  eq(w.log.map(l => [l.channel, l.status]), [["webpush", "error"], ["ntfy", "no_topic"]], "both failures logged");
});

Deno.test("payload_exact_strings", async () => {
  eq(MESSAGES, { plan: "HQ: today's plan is ready", warden: "HQ: warden red" }, "the two messages");
  const v = await vapidKeys(), a = await phone("https://push.test/a");
  const w = world([a.sub]);
  // Extra fields (as if a card's content were smuggled in) never reach the phone.
  await handle(req({ card_key: "warden:x", event: "warden", title: "SECRET", body_md: "SECRET" }), { ...w.deps, ...v, secret: "s3cret", subject: "mailto:x@test.invalid" } as Deps);
  eq(await decrypt(a, w.calls[0].body as Uint8Array<ArrayBuffer>), { title: "HQ", body: "HQ: warden red", url: "/hq/" }, "warden payload");
  eq(JSON.stringify(w.log).includes("SECRET"), false, "no content in the log");
  // Wrong secret, unknown event, bad card key: refused, nothing sent.
  for (const [body, secret, code] of [[{ card_key: "k", event: "plan" }, "nope", 401], [{ card_key: "k", event: "fyi" }, "s3cret", 400], [{ card_key: "", event: "plan" }, "s3cret", 400]] as const) {
    const w2 = world([a.sub]);
    const r = await handle(req(body, secret), { ...w2.deps, ...v, secret: "s3cret", subject: "mailto:x@test.invalid" } as Deps);
    eq(r.status, code, "refused " + JSON.stringify(body));
    eq(w2.calls.length, 0, "nothing sent for a refused request");
  }
});
