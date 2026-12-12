import { expect, test } from "bun:test";
import { checkServices, hostFits, logoProblems } from "./check.ts";
import { nameDomain, selfRun, site } from "./find.ts";

const good = () => ({
  version: 1,
  updated: "2026-12-12",
  categories: [{ id: "dev", label: "Development" }],
  servers: [
    {
      id: "linear",
      label: "Linear",
      about: "Issues, projects and cycles",
      category: "dev",
      maker: "linear.app",
      home: "https://linear.app/docs/mcp",
      url: "https://mcp.linear.app/mcp",
      auth: "oauth",
      logo: false,
      checked: "2026-12-12",
    },
  ],
});
const msgs = (doc: any) => checkServices(doc, "/nonexistent").map((p) => p.msg);

test("a good entry has no errors", () => {
  expect(msgs(good())).toEqual([]);
});

test("an address on another domain than the maker is refused", () => {
  const d = good();
  d.servers[0].url = "https://linear-mcp.example.com/mcp";
  expect(msgs(d).join()).toContain("does not fit maker");
});

test("http, a bad id and a duplicate id are refused", () => {
  const d: any = good();
  d.servers.push({ ...d.servers[0], url: "http://mcp.linear.app/x" });
  d.servers.push({ ...d.servers[0], id: "Bad_ID", url: "https://mcp.linear.app/y" });
  const m = msgs(d).join("\n");
  expect(m).toContain("duplicate id");
  expect(m).toContain("url must be an https address");
  expect(m).toContain("id must match");
});

test("key needs a help page of the maker; clientHelp only for oauth-client", () => {
  const d: any = good();
  d.servers[0].auth = "key";
  expect(msgs(d).join()).toContain("key needs key.help");
  d.servers[0].key = { help: "https://evil.example/keys" };
  expect(msgs(d).join()).toContain("key.help host");
  d.servers[0].key = { help: "https://linear.app/settings/api", header: "Authorization", prefix: "Bearer " };
  expect(msgs(d)).toEqual([]);
  d.servers[0].auth = "oauth";
  d.servers[0].clientHelp = "https://linear.app/x";
  expect(msgs(d).join()).toContain("clientHelp is only for oauth-client");
});

test("logo true needs the file", () => {
  const d: any = good();
  d.servers[0].logo = true;
  expect(msgs(d).join()).toContain("logos/linear.svg is missing");
});

test("hostFits takes subdomains, siblings, and exact sibling hosts only", () => {
  expect(hostFits("mcp.linear.app", "linear.app")).toBe(true);
  expect(hostFits("evillinear.app", "linear.app")).toBe(false);
  expect(hostFits("gmailmcp.googleapis.com", "google.com")).toBe(true);
  expect(hostFits("netlify-mcp.netlify.app", "netlify.com")).toBe(true);
  expect(hostFits("someone.netlify.app", "netlify.com")).toBe(false);
});

test("logo check refuses script, outside links and many colours", () => {
  const plain = '<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z"/></svg>';
  expect(logoProblems(plain)).toEqual([]);
  expect(logoProblems('<svg><script>alert(1)</script></svg>').join()).toContain("script");
  expect(logoProblems('<svg><image href="https://x.example/a.png"/></svg>').length).toBeGreaterThan(0);
  expect(logoProblems('<svg onload="x()"></svg>').join()).toContain("on* event");
  expect(logoProblems('<svg><path fill="#f00"/><path fill="#0f0"/></svg>').join()).toContain("2 colours");
});

test("find: a registry name matches the address domain", () => {
  expect(nameDomain("com.linear/linear")).toBe("linear.com");
  expect(nameDomain("io.github.someone/tool")).toBe(null);
  expect(site("api.example.co.uk")).toBe("example.co.uk");
  expect(selfRun("app.linear/linear", "https://mcp.linear.app/mcp")).toBe(true);
  expect(selfRun("com.someone/linear", "https://mcp.linear.app/mcp")).toBe(false);
  expect(selfRun("com.example/x", "https://{tenant}.example.com/mcp")).toBe(false);
});
