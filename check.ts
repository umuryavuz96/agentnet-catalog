// Checks the catalog files. Bun only, no packages.
//   bun check.ts                 the form of services.json, identities.json, curated.json and the logos
//   bun check.ts --live          also asks every server one unsigned `initialize` and reads its sign-in metadata
//   bun check.ts --live --write  also sets `checked` to today on every server that passed
//   bun check.ts --live --only linear,notion   live check for these ids only
// The form check also reads icons/: each icon is safe to show, and each file belongs to an entry and to a line of icons/SOURCES.md.
// Exit code 1 when any error is found.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = import.meta.dir;
const ID = /^[a-z0-9][a-z0-9-]{0,27}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const COLOR = /^#[0-9A-Fa-f]{6}$/;
/** A Lucide icon name (lucide.dev); a reader that does not know it draws its own. */
const ICON = /^[a-z0-9]+(?:-[a-z0-9]+){0,3}$/;
const AUTH = ["oauth", "oauth-client", "key", "none"] as const;
const UA = "agentnet-catalog-check/1 (+https://github.com/umuryavuz96/agentnet-catalog)";
const PROTOCOL = "2025-06-18";

// A maker that serves its MCP or its docs from a second domain it owns.
// Add a line only with a page of the maker that shows the second domain is theirs.
// A full host (netlify-mcp.netlify.app) allows that host only; a domain allows its subdomains too.
export const SIBLINGS: Record<string, string[]> = {
  "google.com": ["googleapis.com"],
  "github.com": ["githubcopilot.com"],
  "sentry.io": ["sentry.dev"],
  "slack.com": ["slack.dev"],
  "todoist.com": ["todoist.net"],
  "neon.tech": ["neon.com"],
  "clickhouse.com": ["clickhouse.cloud"],
  "runwayml.com": ["runway.com"],
  "goshippo.com": ["shippo.com"],
  "devin.ai": ["deepwiki.com"],
  "netlify.com": ["netlify-mcp.netlify.app"],
};

type Problem = { where: string; msg: string };

export function hostFits(host: string, maker: string): boolean {
  const ok = [maker, ...(SIBLINGS[maker] ?? [])];
  return ok.some((d) => host === d || host.endsWith("." + d));
}

function httpsHost(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && !u.username && !u.password ? u.hostname : null;
  } catch {
    return null;
  }
}

const isStrList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 40);

// A logo is plain: one SVG, one colour, no script, no outside link, no embedded picture.
export function logoProblems(svg: string): string[] {
  const out: string[] = [];
  const s = svg.trim();
  if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(s)) out.push("does not start with <svg");
  if (s.length > 64_000) out.push("over 64 KB");
  if (/<script/i.test(s)) out.push("has <script>");
  if (/<(foreignObject|image|iframe|object|embed|use)\b/i.test(s)) out.push("has an element that can load or embed content");
  if (/\son[a-z]+\s*=/i.test(s)) out.push("has an on* event attribute");
  if (/(xlink:)?href\s*=\s*["'](?!#)/i.test(s)) out.push("has a link that is not inside the file");
  if (/url\(\s*["']?(?!#)/i.test(s)) out.push("has url() to outside the file");
  if (/@import/i.test(s)) out.push("has @import");
  if (/<!ENTITY/i.test(s)) out.push("has an entity declaration");
  const colors = new Set<string>();
  for (const m of s.matchAll(/(?:fill|stroke|stop-color|color)\s*[:=]\s*["']?\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\)|[a-z]+)/gi)) {
    const c = m[1].toLowerCase();
    if (!["none", "currentcolor", "transparent", "inherit"].includes(c)) colors.add(c);
  }
  if (colors.size > 1) out.push(`has ${colors.size} colours (${[...colors].join(", ")})`);
  return out;
}

// An icon is the maker's own picture in its own colours (icons/SOURCES.md). It must run nothing and load nothing,
// by the same rule as agentnet's reader (src/net/catalog/catalog.ts plainSvg): change the file, never this rule.
export const ICON_KINDS = ["svg", "png"] as const;
const SVG_MAX = 32 * 1024, PNG_MAX = 40 * 1024, PNG_MIN_PX = 80, PNG_MAX_PX = 256;
const NOT_PLAIN = /<\s*(?:script|foreignobject|iframe|embed|object|image|audio|video|a|style|link|meta|animate|set|handler)\b|<!(?:entity|doctype)|\bon[a-z]+\s*=|javascript:|data:|@import|url\s*\(\s*['"]?(?!#)|\bhref\s*=\s*['"]?(?!#)/i;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export function iconProblems(b: Buffer, kind: string): string[] {
  const out: string[] = [];
  if (kind === "svg") {
    const s = b.toString("utf8");
    if (b.length > SVG_MAX) out.push("over 32 KB");
    if (!/^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(s)) out.push("does not start with <svg");
    const m = NOT_PLAIN.exec(s);
    if (m) out.push(`has ${JSON.stringify(m[0].slice(0, 20))}: no script, style, event, link out, embedded picture or entity`);
  } else if (kind === "png") {
    if (b.length < 33 || !b.subarray(0, 8).equals(PNG_SIG) || b.toString("latin1", 12, 16) !== "IHDR") return ["is not a PNG by its first bytes"];
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    if (b.length > PNG_MAX) out.push("over 40 KB");
    if (w !== h) out.push(`is ${w}x${h}, not square`);
    if (Math.max(w, h) > PNG_MAX_PX) out.push(`is ${w}x${h}, over ${PNG_MAX_PX} px`);
    if (Math.min(w, h) < PNG_MIN_PX) out.push(`is ${w}x${h}, under ${PNG_MIN_PX} px: blurred at 40 px on a double-density screen`);
  } else out.push("is not svg or png");
  return out;
}

/** Every file in icons/ belongs to an entry, and every entry with an icon has its line in icons/SOURCES.md. */
export function checkIconFiles(doc: any, files: string[], sources: string): Problem[] {
  const p: Problem[] = [];
  const want = new Set((doc?.servers ?? []).filter((s: any) => ICON_KINDS.includes(s?.icon)).map((s: any) => `${s.id}.${s.icon}`));
  for (const f of files) if (f !== "SOURCES.md" && !want.has(f)) p.push({ where: "icons", msg: `icons/${f} has no entry with that icon` });
  for (const s of doc?.servers ?? []) {
    if (!ICON_KINDS.includes(s?.icon)) continue;
    const line = sources.split("\n").find((l) => l.startsWith(`| ${s.id} |`));
    if (!line || !/\|\s*https:\/\/\S+/.test(line) || !/\d{4}-\d{2}-\d{2}\s*\|\s*$/.test(line)) p.push({ where: `icons ${s.id}`, msg: `icons/SOURCES.md has no line for ${s.id} with its address and day` });
  }
  return p;
}

export function checkServices(doc: any, root = ROOT): Problem[] {
  const p: Problem[] = [];
  const add = (where: string, msg: string) => p.push({ where, msg });
  if (doc?.version !== 1) add("services.json", "version must be 1");
  if (!DAY.test(doc?.updated ?? "")) add("services.json", "updated must be YYYY-MM-DD");
  const cats = new Set<string>();
  for (const c of doc?.categories ?? []) {
    if (!ID.test(c?.id ?? "") || typeof c?.label !== "string" || !c.label) add("categories", `bad category ${JSON.stringify(c)}`);
    if (c?.icon !== undefined && !ICON.test(c.icon)) add("categories", `icon of ${c?.id} must be an icon name like credit-card`);
    if (cats.has(c?.id)) add("categories", `duplicate category ${c.id}`);
    cats.add(c?.id);
  }
  if (!Array.isArray(doc?.servers)) {
    add("services.json", "servers must be a list");
    return p;
  }
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const [i, s] of doc.servers.entries()) {
    const w = `servers[${i}] ${s?.id ?? "?"}`;
    if (!ID.test(s?.id ?? "")) add(w, "id must match ^[a-z0-9][a-z0-9-]{0,27}$");
    if (ids.has(s?.id)) add(w, "duplicate id");
    ids.add(s?.id);
    if (typeof s?.label !== "string" || s.label.length < 1 || s.label.length > 40) add(w, "label must be 1-40 characters");
    if (typeof s?.about !== "string" || !s.about || s.about.length > 90 || /\n/.test(s.about)) add(w, "about must be one line of 1-90 characters");
    if (!cats.has(s?.category)) add(w, `unknown category ${s?.category}`);
    const maker = s?.maker;
    if (typeof maker !== "string" || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(maker)) add(w, "maker must be a domain like linear.app");
    const home = httpsHost(s?.home);
    const url = httpsHost(s?.url);
    if (!home) add(w, "home must be an https address");
    if (!url) add(w, "url must be an https address");
    if (home && typeof maker === "string" && !hostFits(home, maker)) add(w, `home host ${home} does not fit maker ${maker}`);
    if (url && typeof maker === "string" && !hostFits(url, maker)) add(w, `url host ${url} does not fit maker ${maker}`);
    if (urls.has(s?.url)) add(w, "the same url is in the list twice");
    urls.add(s?.url);
    if (!AUTH.includes(s?.auth)) add(w, `auth must be one of ${AUTH.join(", ")}`);
    if (s?.auth === "oauth-client") {
      if (!httpsHost(s?.clientHelp)) add(w, "oauth-client needs clientHelp, an https address");
    } else if (s?.clientHelp !== undefined) add(w, "clientHelp is only for oauth-client");
    if (s?.auth === "key") {
      const k = s?.key;
      const help = httpsHost(k?.help);
      if (!help) add(w, "key needs key.help, the maker's https page where the owner makes a key");
      else if (typeof maker === "string" && !hostFits(help, maker)) add(w, `key.help host ${help} does not fit maker ${maker}`);
      if (k?.header !== undefined && (typeof k.header !== "string" || !/^[A-Za-z0-9-]{1,60}$/.test(k.header))) add(w, "key.header must be a header name");
      if (k?.prefix !== undefined && (typeof k.prefix !== "string" || k.prefix.length > 20 || /[\r\n]/.test(k.prefix))) add(w, "key.prefix must be a short string");
    } else if (s?.key !== undefined) add(w, "key is only for auth key");
    if (s?.scopes !== undefined) {
      const sc = s.scopes;
      if (typeof sc !== "object" || !["read", "all"].every((k) => sc[k] === undefined || isStrList(sc[k]))) add(w, "scopes must be { read?: [..], all?: [..] }");
    }
    if (s?.words !== undefined && !isStrList(s.words)) add(w, "words must be a list of short strings");
    if (typeof s?.logo !== "boolean") add(w, "logo must be true or false");
    if (s?.logo === true) {
      const f = join(root, "logos", `${s.id}.svg`);
      if (!existsSync(f)) add(w, `logo is true but logos/${s.id}.svg is missing`);
      else for (const m of logoProblems(readFileSync(f, "utf8"))) add(w, `logo ${m}`);
    }
    if (s?.icon !== undefined) {
      if (!ICON_KINDS.includes(s.icon)) add(w, "icon must be svg or png");
      else {
        const f = join(root, "icons", `${s.id}.${s.icon}`);
        if (!existsSync(f)) add(w, `icon is ${s.icon} but icons/${s.id}.${s.icon} is missing`);
        else for (const m of iconProblems(readFileSync(f), s.icon)) add(w, `icon ${m}`);
      }
    }
    if (s?.color !== undefined && !COLOR.test(s.color)) add(w, "color must be #RRGGBB");
    if (!DAY.test(s?.checked ?? "")) add(w, "checked must be YYYY-MM-DD");
  }
  return p;
}

export function checkIdentities(doc: any, root = ROOT): Problem[] {
  const p: Problem[] = [];
  const add = (where: string, msg: string) => p.push({ where, msg });
  if (doc?.version !== 1) add("identities.json", "version must be 1");
  if (!DAY.test(doc?.updated ?? "")) add("identities.json", "updated must be YYYY-MM-DD");
  const cats = new Set<string>();
  for (const c of doc?.categories ?? []) {
    if (!ID.test(c?.id ?? "") || typeof c?.label !== "string" || !c.label) add("categories", `bad category ${JSON.stringify(c)}`);
    if (c?.icon !== undefined && !ICON.test(c.icon)) add("categories", `icon of ${c?.id} must be an icon name like credit-card`);
    cats.add(c?.id);
  }
  if (!Array.isArray(doc?.identities)) {
    add("identities.json", "identities must be a list");
    return p;
  }
  const ids = new Set<string>();
  for (const [i, s] of doc.identities.entries()) {
    const w = `identities[${i}] ${s?.id ?? "?"}`;
    if (!ID.test(s?.id ?? "")) add(w, "id must match ^[a-z0-9][a-z0-9-]{0,27}$");
    if (ids.has(s?.id)) add(w, "duplicate id");
    ids.add(s?.id);
    if (typeof s?.label !== "string" || s.label.length < 1 || s.label.length > 40) add(w, "label must be 1-40 characters");
    if (typeof s?.about !== "string" || !s.about || s.about.length > 120 || /\n/.test(s.about)) add(w, "about must be one line of 1-120 characters");
    if (!cats.has(s?.category)) add(w, `unknown category ${s?.category}`);
    if (s?.words !== undefined && !isStrList(s.words)) add(w, "words must be a list of short strings");
    if (typeof s?.license !== "string" || !s.license) add(w, "license is missing");
    if (typeof s?.author !== "string" || !s.author) add(w, "author is missing");
    if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/blob\/[0-9a-f]{40}\//.test(s?.source ?? "")) add(w, "source must be a github blob address pinned to a full commit");
    if (!DAY.test(s?.checked ?? "")) add(w, "checked must be YYYY-MM-DD");
    const f = join(root, "identities", `${s?.id}.md`);
    if (!existsSync(f)) add(w, `identities/${s?.id}.md is missing`);
    else {
      const sha = createHash("sha256").update(readFileSync(f)).digest("hex");
      if (s?.sha256 !== sha) add(w, `sha256 does not match identities/${s.id}.md (${sha})`);
    }
  }
  return p;
}

// ---- curated.json: picks, uses, starter sets and "goes well with", per kind ----

const CURATED_KINDS = { services: "service", identities: "identity" } as const;
type CuratedKind = keyof typeof CURATED_KINDS;
/** Words that say we measured something: the page shows only what we chose, and calls a pick a pick. */
const MEASURE = /\b(?:popular|trending|most[- ](?:used|loved|liked)|best[- ]?sell\w*|top[- ]?\d+|#\s*\d|\d[\d,.]*\s*(?:k|m|%|users|teams|people|installs|downloads|stars))\b/i;
/** Our own words: one line, no address, no markup. */
function wordsProblem(v: unknown, max: number): string | null {
  if (typeof v !== "string" || !v.trim() || v.length > max || /[\n\r]/.test(v)) return `must be one line of 1-${max} characters`;
  if (/https?:|www\.|[<>{}\[\]`*_|\\]/i.test(v) || /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/.test(v)) return "must be plain words";
  if (MEASURE.test(v)) return "must not claim a measure";
  return null;
}

/** curated.json: every id exists in services.json or identities.json, our own plain words of at most 90 characters. */
/** A pick's line fits two lines of a card in the window (measured at 1040 px: 62 characters fit, 63 did not always). */
export const WHY_MAX = 56;

export function checkCurated(doc: any, known: Record<CuratedKind, Set<string>>): Problem[] {
  const p: Problem[] = [];
  const add = (where: string, msg: string) => p.push({ where, msg });
  if (doc?.version !== 1) add("curated.json", "version must be 1");
  if (!DAY.test(doc?.updated ?? "")) add("curated.json", "updated must be YYYY-MM-DD");
  for (const kind of Object.keys(CURATED_KINDS) as CuratedKind[]) {
    const part = doc?.[kind];
    if (part === undefined) continue;
    const one = CURATED_KINDS[kind], has = known[kind];
    const item = (where: string, id: unknown) => { if (typeof id !== "string" || !has.has(id)) add(where, `unknown ${one} ${String(id)}`); };
    const words = (where: string, field: string, v: unknown, max: number) => { const m = wordsProblem(v, max); if (m) add(where, `${field} ${m}`); };
    if (typeof part !== "object" || part === null) { add(kind, "must be an object"); continue; }
    if (part.picks !== undefined) {
      if (!Array.isArray(part.picks) || part.picks.length > 12) add(`${kind}.picks`, "must be a list of at most 12");
      else {
        const seen = new Set<string>();
        part.picks.forEach((x: any, i: number) => {
          const w = `${kind}.picks[${i}]`;
          if (!has.has(x?.id)) return add(w, `unknown ${one} ${x?.id}`);
          if (seen.has(x.id)) add(`${w} ${x.id}`, "duplicate id");
          seen.add(x.id);
          words(`${w} ${x.id}`, "why", x?.why, WHY_MAX);
        });
      }
    }
    for (const g of ["uses", "sets"] as const) {
      if (part[g] === undefined) continue;
      if (!Array.isArray(part[g]) || part[g].length > 24) { add(`${kind}.${g}`, "must be a list of at most 24"); continue; }
      const ids = new Set<string>(), min = g === "sets" ? 2 : 1;
      part[g].forEach((x: any, i: number) => {
        const w = `${kind}.${g}[${i}] ${x?.id ?? "?"}`;
        if (!ID.test(x?.id ?? "")) add(w, "id must match ^[a-z0-9][a-z0-9-]{0,27}$");
        if (ids.has(x?.id)) add(w, "duplicate id");
        ids.add(x?.id);
        words(w, "label", x?.label, 40);
        words(w, "about", x?.about, 90);
        if (!Array.isArray(x?.items) || x.items.length < min || x.items.length > 8) return add(w, `a ${g === "sets" ? "set" : "use"} needs ${min}-8 items`);
        const seen = new Set<string>();
        for (const id of x.items) { item(w, id); if (seen.has(id)) add(w, `${id} is in the list twice`); seen.add(id); }
      });
    }
    if (part.goesWith !== undefined) {
      if (typeof part.goesWith !== "object" || part.goesWith === null || Array.isArray(part.goesWith)) { add(`${kind}.goesWith`, "must be an object of id: [ids]"); continue; }
      for (const [id, list] of Object.entries(part.goesWith)) {
        const w = `${kind}.goesWith.${id}`;
        item(w, id);
        if (!Array.isArray(list) || !list.length || list.length > 8) { add(w, "must name 1-8 ids"); continue; }
        for (const x of list) { item(w, x); if (x === id) add(w, "goes well with itself"); }
      }
    }
  }
  return p;
}

// ---- live check ----

export type Live = { id: string; ok: boolean; found: string; note: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string): Promise<any | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

function wellKnown(base: string, name: string): string[] {
  const u = new URL(base);
  const path = u.pathname.replace(/\/$/, "");
  const out = [];
  if (path) out.push(`${u.origin}/.well-known/${name}${path}`);
  out.push(`${u.origin}/.well-known/${name}`);
  return out;
}

function readParam(header: string, name: string): string | null {
  const m = header.match(new RegExp(`${name}="([^"]+)"`, "i"));
  return m ? m[1] : null;
}

// What the sign-in metadata says: "oauth" (a client registers itself), "oauth-client" (no self registration) or null (no metadata).
async function signIn(url: string, wwwAuth: string, pause: () => Promise<void>): Promise<{ kind: "oauth" | "oauth-client" | null; note: string }> {
  let prm: any = null;
  const named = readParam(wwwAuth, "resource_metadata");
  for (const u of named ? [named] : wellKnown(url, "oauth-protected-resource")) {
    await pause();
    prm = await get(u);
    if (prm?.authorization_servers?.length) break;
  }
  const issuers: string[] = prm?.authorization_servers ?? [];
  const tries = issuers.length ? issuers : [new URL(url).origin];
  for (const issuer of tries) {
    for (const u of [...wellKnown(issuer, "oauth-authorization-server"), ...wellKnown(issuer, "openid-configuration")]) {
      await pause();
      const as = await get(u);
      if (!as?.authorization_endpoint) continue;
      const self = !!as.registration_endpoint || as.client_id_metadata_document_supported === true;
      return { kind: self ? "oauth" : "oauth-client", note: `sign-in at ${new URL(as.authorization_endpoint).host}${self ? (as.registration_endpoint ? ", self registration" : ", client metadata document") : ", no self registration"}` };
    }
  }
  return { kind: null, note: prm ? "resource metadata without a sign-in server" : "no sign-in metadata" };
}

function parseRpc(text: string, type: string): any | null {
  try {
    if (type.includes("text/event-stream")) {
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const j = JSON.parse(line.slice(5).trim());
        if (j?.jsonrpc === "2.0") return j;
      }
      return null;
    }
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function liveOne(s: any, pause: () => Promise<void>): Promise<Live> {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "agentnet-catalog-check", version: "1" } },
  });
  let r: Response;
  await pause();
  try {
    r = await fetch(s.url, {
      method: "POST",
      headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": PROTOCOL },
      body,
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    return { id: s.id, ok: false, found: "no answer", note: String((e as Error).message ?? e).slice(0, 80) };
  }
  const finalHost = new URL(r.url || s.url).hostname;
  if (!hostFits(finalHost, s.maker)) return { id: s.id, ok: false, found: "redirect", note: `went to ${finalHost}` };
  const type = r.headers.get("content-type") ?? "";
  const wwwAuth = r.headers.get("www-authenticate") ?? "";
  // Read at most the start of a stream: an SSE answer can stay open.
  let text = "";
  try {
    const reader = r.body?.getReader();
    const dec = new TextDecoder();
    const until = Date.now() + 10_000;
    while (reader && text.length < 200_000 && Date.now() < until) {
      const { value, done } = await Promise.race([reader.read(), sleep(10_000).then(() => ({ value: undefined, done: true }))]);
      if (done) break;
      text += dec.decode(value, { stream: true });
      if (type.includes("event-stream") && /\n\n/.test(text) && /"jsonrpc"/.test(text)) break;
    }
    reader?.cancel().catch(() => {});
  } catch {}

  if (r.status === 200 || r.status === 202) {
    const j = parseRpc(text, type);
    const info = j?.result?.serverInfo;
    if (!info) return { id: s.id, ok: false, found: `HTTP ${r.status}, not MCP`, note: text.slice(0, 80).replace(/\s+/g, " ") };
    const mcp = `MCP ${info.name ?? "?"} ${info.version ?? ""}`.trim();
    // Some servers answer initialize without a sign-in and ask for it later: the metadata tells.
    const si = await signIn(s.url, wwwAuth, pause);
    if (s.auth === "none") return { id: s.id, ok: si.kind === null, found: si.kind ?? "none", note: si.kind ? `${mcp}; ${si.note}` : mcp };
    if (s.auth === "key") return { id: s.id, ok: si.kind !== "oauth", found: si.kind ?? "key?", note: `${mcp}; ${si.note}${si.kind === "oauth" ? "; use oauth" : ""}` };
    return { id: s.id, ok: si.kind === s.auth, found: si.kind ?? "none", note: `${mcp}; ${si.note}` };
  }
  if (r.status === 401 || r.status === 403) {
    const si = await signIn(s.url, wwwAuth, pause);
    const found = si.kind ?? "key";
    if (s.auth === "none") return { id: s.id, ok: false, found, note: `HTTP ${r.status}; ${si.note}` };
    if (s.auth === "key") {
      // A key server may show OAuth metadata as well; self registration means the owner should sign in instead.
      return { id: s.id, ok: si.kind !== "oauth", found, note: `HTTP ${r.status}; ${si.note}${si.kind === "oauth" ? "; use oauth" : ""}` };
    }
    return { id: s.id, ok: si.kind === s.auth, found, note: `HTTP ${r.status}; ${si.note}` };
  }
  return { id: s.id, ok: false, found: `HTTP ${r.status}`, note: text.slice(0, 80).replace(/\s+/g, " ") };
}

// The home page should name the address. A page drawn by script has no text to read, so this only warns.
export async function homeNames(s: any, pause: () => Promise<void>): Promise<boolean> {
  try {
    await pause();
    const r = await fetch(s.home, { headers: { "User-Agent": UA, Accept: "text/html,*/*" }, signal: AbortSignal.timeout(15_000) });
    const text = (await r.text()).replace(/\\\//g, "/");
    return text.includes(new URL(s.url).host);
  } catch {
    return false;
  }
}

// One request at a time per host, a pause between requests to the same host, a few hosts at once.
export async function liveAll(servers: any[], parallel = 6, gapMs = 1000): Promise<Live[]> {
  const byHost = new Map<string, any[]>();
  for (const s of servers) {
    const h = new URL(s.url).hostname.split(".").slice(-2).join(".");
    byHost.set(h, [...(byHost.get(h) ?? []), s]);
  }
  const queues = [...byHost.values()];
  const out: Live[] = [];
  const lastAt = new Map<string, number>();
  async function worker() {
    for (let q = queues.shift(); q; q = queues.shift()) {
      for (const s of q) {
        const key = new URL(s.url).hostname;
        const pause = async () => {
          const wait = (lastAt.get(key) ?? 0) + gapMs - Date.now();
          if (wait > 0) await sleep(wait);
          lastAt.set(key, Date.now());
        };
        const res = await liveOne(s, pause);
        if (res.ok && !(await homeNames(s, pause))) res.note += `; WARN home page text does not name ${new URL(s.url).host}`;
        out.push(res);
        console.log(`${res.ok ? "PASS" : "FAIL"} ${s.id.padEnd(28)} entry=${s.auth.padEnd(12)} found=${res.found.padEnd(12)} ${res.note}`);
      }
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));
  return out;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const live = args.includes("--live");
  const write = args.includes("--write");
  const only = args.includes("--only") ? new Set(args[args.indexOf("--only") + 1].split(",")) : null;
  const problems: Problem[] = [];
  const read = (f: string) => JSON.parse(readFileSync(join(ROOT, f), "utf8"));
  const services = read("services.json");
  problems.push(...checkServices(services));
  const iconDir = join(ROOT, "icons");
  if (existsSync(iconDir)) problems.push(...checkIconFiles(services, readdirSync(iconDir).filter((f) => !f.startsWith(".")), existsSync(join(iconDir, "SOURCES.md")) ? readFileSync(join(iconDir, "SOURCES.md"), "utf8") : ""));
  const identities = existsSync(join(ROOT, "identities.json")) ? read("identities.json") : null;
  if (identities) problems.push(...checkIdentities(identities));
  if (existsSync(join(ROOT, "curated.json"))) {
    const ids = (l: any) => new Set<string>((Array.isArray(l) ? l : []).map((x: any) => x?.id));
    problems.push(...checkCurated(read("curated.json"), { services: ids(services.servers), identities: ids(identities?.identities) }));
  }
  for (const x of problems) console.log(`ERROR ${x.where}: ${x.msg}`);
  console.log(`form: ${services.servers.length} servers, ${problems.length} errors`);
  let failed = 0;
  if (live) {
    const list = services.servers.filter((s: any) => !only || only.has(s.id));
    const res = await liveAll(list);
    failed = res.filter((x) => !x.ok).length;
    console.log(`live: ${res.length - failed} pass, ${failed} fail`);
    if (write) {
      const today = new Date().toISOString().slice(0, 10);
      const pass = new Set(res.filter((x) => x.ok).map((x) => x.id));
      for (const s of services.servers) if (pass.has(s.id)) s.checked = today;
      writeFileSync(join(ROOT, "services.json"), JSON.stringify(services, null, 2) + "\n");
      console.log(`wrote checked=${today} on ${pass.size} servers`);
    }
  }
  process.exit(problems.length || failed ? 1 : 0);
}
