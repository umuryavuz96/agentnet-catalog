// Lists servers in the official MCP registry that are not in services.json yet and look run by their own maker:
// the registry name's domain (com.linear/... -> linear.com) is the domain of the server address.
// Bun only, no packages. It reads the registry and prints; it changes no file and calls no MCP server.
//   bun find.ts                  every candidate
//   bun find.ts --grep calendar  only candidates whose name, title or text has this word
//   bun find.ts --max 50         stop after 50 lines
// A candidate is a lead, not a fact: open its page, check that the maker names the address, then add it
// and run `bun check.ts --live --only <id>`.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SIBLINGS } from "./check.ts";

const REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers";
const UA = "agentnet-catalog-find/1 (+https://github.com/umuryavuz96/agentnet-catalog)";

// The part of a host a company registers: two labels, or three for names like example.co.uk.
export function site(host: string): string {
  const p = host.toLowerCase().split(".");
  const two = p.slice(-2).join(".");
  if (p.length >= 3 && /^(co|com|org|net|ac|gov)\.[a-z]{2}$/.test(two)) return p.slice(-3).join(".");
  return two;
}

// com.linear/linear -> linear.com; io.github.someone/x has no domain of its own.
export function nameDomain(name: string): string | null {
  const ns = name.split("/")[0];
  if (/^io\.github\./.test(ns)) return null;
  const parts = ns.split(".").reverse();
  return parts.length >= 2 ? parts.join(".") : null;
}

export function selfRun(name: string, url: string): boolean {
  const d = nameDomain(name);
  if (!d) return false;
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || url.includes("{")) return false;
    host = u.hostname;
  } catch {
    return false;
  }
  const maker = site(d);
  return site(host) === maker || (SIBLINGS[maker] ?? []).some((x) => host === x || host.endsWith("." + x));
}

type Entry = { server: any; _meta?: any };

async function* registry(): AsyncGenerator<Entry> {
  let cursor: string | undefined;
  for (;;) {
    const u = `${REGISTRY}?limit=100&version=latest${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const r = await fetch(u, { headers: { "User-Agent": UA, Accept: "application/json" } });
    if (!r.ok) throw new Error(`registry answered HTTP ${r.status}`);
    const page = (await r.json()) as { servers: Entry[]; metadata?: { nextCursor?: string } };
    yield* page.servers;
    cursor = page.metadata?.nextCursor;
    if (!cursor || !page.servers.length) return;
    await Bun.sleep(250); // be gentle with the registry
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const grep = args.includes("--grep") ? args[args.indexOf("--grep") + 1].toLowerCase() : null;
  const max = args.includes("--max") ? Number(args[args.indexOf("--max") + 1]) : Infinity;
  const have = JSON.parse(readFileSync(join(import.meta.dir, "services.json"), "utf8")).servers as any[];
  const haveUrls = new Set(have.map((s) => s.url.replace(/\/$/, "")));
  const haveMakers = new Set(have.map((s) => s.maker));
  const seen = new Set<string>();
  let n = 0;
  for await (const e of registry()) {
    const s = e.server;
    const meta = e._meta?.["io.modelcontextprotocol.registry/official"];
    if (meta?.status && meta.status !== "active") continue;
    for (const r of s.remotes ?? []) {
      if (r.type !== "streamable-http" || !selfRun(s.name, r.url)) continue;
      const url = String(r.url).replace(/\/$/, "");
      if (haveUrls.has(url) || seen.has(url)) continue;
      const text = `${s.name} ${s.title ?? ""} ${s.description ?? ""}`.toLowerCase();
      if (grep && !text.includes(grep)) continue;
      seen.add(url);
      const maker = site(nameDomain(s.name)!);
      const tag = haveMakers.has(maker) ? "more " : "new  ";
      console.log(`${tag}${maker.padEnd(24)} ${r.url}  ${s.title ?? s.name}  ${s.websiteUrl ?? ""}`.trimEnd());
      if (++n >= max) process.exit(0);
      break;
    }
  }
  console.error(`${n} candidates`);
}
