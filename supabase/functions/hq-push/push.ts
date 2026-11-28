// hq-push logic, no globals: everything it touches comes in through Deps so test.ts can fake it.
// Web push is RFC 8291 (aes128gcm) with RFC 8292 VAPID, on WebCrypto only. Decisions: D-018, D-064.
export const MESSAGES = { plan: "HQ: today's plan is ready", warden: "HQ: warden red" } as const;
export type Event = keyof typeof MESSAGES;
export type Sub = { id: number; endpoint: string; p256dh: string; auth: string };
export type LogRow = { card_key: string; channel: "webpush" | "ntfy"; status: string; detail?: string };
export type Deps = {
  fetch: typeof fetch;
  store: {
    subscriptions(): Promise<Sub[]>;
    deleteSubscription(id: number): Promise<void>;
    log(row: LogRow): Promise<void>;
    ntfyTopic(): Promise<string | null>;
  };
  secret: string;        // shared with the database trigger (Vault hq_push_secret)
  publicKey: string;     // VAPID, base64url raw P-256 point
  privateKey: string;    // VAPID, base64url d
  subject: string;       // mailto: or https: contact for push services
  timeoutMs?: number;
};
const HQ_URL = "https://bitzyspider.com/hq/";
type Bytes = Uint8Array<ArrayBuffer>;
const te = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const cat = (...a: Uint8Array[]): Bytes => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

function sameSecret(a: string, b: string) {     // constant time for equal lengths
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, len: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, len * 8));
}
export async function encrypt(sub: Sub, plaintext: Uint8Array) {
  const uaPub = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ikm = await hkdf(auth, shared, cat(te.encode("WebPush: info\0"), uaPub, asPub), 32);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, cat(plaintext, new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asPub.length]), asPub, ct);
}
export async function vapidHeader(endpoint: string, d: Deps) {
  const pub = unb64u(d.publicKey);
  const key = await crypto.subtle.importKey("jwk",
    { kty: "EC", crv: "P-256", d: d.privateKey, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: false },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: d.subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(head + "." + body)));
  return "vapid t=" + head + "." + body + "." + b64u(sig) + ", k=" + d.publicKey;
}
async function timed(d: Deps, url: string, init: RequestInit) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), d.timeoutMs ?? 8000);
  try { return await d.fetch(url, { ...init, signal: ac.signal }); } finally { clearTimeout(t); }
}
const safeLog = async (d: Deps, r: LogRow) => { try { await d.store.log(r); } catch { /* the log is optional */ } };

export async function send(cardKey: string, event: Event, d: Deps) {
  const message = MESSAGES[event];
  const payload = te.encode(JSON.stringify({ title: "HQ", body: message, url: "/hq/" }));
  let delivered = 0;
  let subs: Sub[] = [];
  try { subs = await d.store.subscriptions(); } catch { subs = []; }
  for (const s of subs) {
    try {
      const res = await timed(d, s.endpoint, {
        method: "POST",
        headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "high",
                   Authorization: await vapidHeader(s.endpoint, d) },
        body: await encrypt(s, payload),
      });
      if (res.status === 404 || res.status === 410) {
        try { await d.store.deleteSubscription(s.id); } catch { /* retried next time */ }
        await safeLog(d, { card_key: cardKey, channel: "webpush", status: "gone", detail: String(res.status) });
      } else if (res.ok) {
        delivered++;
        await safeLog(d, { card_key: cardKey, channel: "webpush", status: "sent" });
      } else {
        await safeLog(d, { card_key: cardKey, channel: "webpush", status: "error", detail: String(res.status) });
      }
    } catch (e) {
      await safeLog(d, { card_key: cardKey, channel: "webpush", status: "error", detail: e instanceof DOMException && e.name === "AbortError" ? "timeout" : "fetch failed" });
    }
  }
  if (delivered > 0) return;
  let topic: string | null = null;
  try { topic = await d.store.ntfyTopic(); } catch { topic = null; }
  if (!topic) return safeLog(d, { card_key: cardKey, channel: "ntfy", status: "no_topic" });
  try {
    const res = await timed(d, "https://ntfy.sh/" + encodeURIComponent(topic), {
      method: "POST", headers: { Title: "HQ", Click: HQ_URL, Priority: "high" }, body: message,
    });
    await safeLog(d, res.ok ? { card_key: cardKey, channel: "ntfy", status: "sent" } : { card_key: cardKey, channel: "ntfy", status: "error", detail: String(res.status) });
  } catch (e) {
    await safeLog(d, { card_key: cardKey, channel: "ntfy", status: "error", detail: e instanceof DOMException && e.name === "AbortError" ? "timeout" : "fetch failed" });
  }
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method !== "POST" || !sameSecret(req.headers.get("x-hq-push-secret") ?? "", d.secret)) return new Response("no", { status: 401 });
  let body: { card_key?: unknown; event?: unknown };
  try { body = await req.json(); } catch { return new Response("bad", { status: 400 }); }
  const key = body.card_key, event = body.event;
  if (typeof key !== "string" || !/^[\w:.\-]{1,200}$/.test(key) || (event !== "plan" && event !== "warden")) return new Response("bad", { status: 400 });
  await send(key, event, d);
  return new Response("ok", { status: 200 });
}
