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

// ---- curated.json ----
import { checkCurated } from "./check.ts";

const curated = (): any => ({
  version: 1,
  updated: "2026-12-12",
  services: {
    picks: [{ id: "linear", why: "Agents file and close issues where the team plans." }],
    uses: [{ id: "track-work", label: "Track my team's work", about: "Issues and boards.", items: ["linear", "jira"] }],
    sets: [{ id: "product", label: "Product team", about: "Plans and issues.", items: ["linear", "jira"] }],
    goesWith: { linear: ["jira"] },
  },
  identities: { picks: [{ id: "debugger", why: "Starts from the error." }], uses: [], sets: [], goesWith: {} },
});
const known = { services: new Set(["linear", "jira"]), identities: new Set(["debugger"]) };
const cmsgs = (doc: any) => checkCurated(doc, known).map((p) => `${p.where}: ${p.msg}`);

test("curated: a good file has no errors", () => {
  expect(cmsgs(curated())).toEqual([]);
});

test("curated: every id must exist in its own list", () => {
  const d = curated();
  d.services.picks.push({ id: "nobody", why: "A line." });
  d.services.uses[0].items.push("debugger"); // an identity, not a service
  d.services.goesWith.ghost = ["linear"];
  d.identities.goesWith.debugger = ["linear"];
  const m = cmsgs(d).join("\n");
  expect(m).toContain("services.picks[1]: unknown service nobody");
  expect(m).toContain("services.uses[0] track-work: unknown service debugger");
  expect(m).toContain("services.goesWith.ghost: unknown service ghost");
  expect(m).toContain("identities.goesWith.debugger: unknown identity linear");
});

test("curated: plain words of at most 90 characters (a why 56), no claims we did not measure", () => {
  const d = curated();
  d.services.picks[0].why = "x".repeat(91);
  d.services.uses[0].about = "See https://example.com for more";
  d.services.sets[0].about = "The most popular set";
  d.services.sets[0].label = "Used by 10,000 teams";
  d.identities.picks[0].why = "<b>bold</b>";
  const m = cmsgs(d).join("\n");
  expect(m).toContain("services.picks[0] linear: why must be one line of 1-56 characters");
  expect(m).toContain("services.uses[0] track-work: about must be plain words");
  expect(m).toContain("services.sets[0] product: about must not claim a measure");
  expect(m).toContain("services.sets[0] product: label must not claim a measure");
  expect(m).toContain("identities.picks[0] debugger: why must be plain words");
});

test("curated: a set needs two items, ids are unique, version 1", () => {
  const d = curated();
  d.version = 2;
  d.services.sets[0].items = ["linear"];
  d.services.uses.push({ ...d.services.uses[0] });
  d.services.uses[0].items = ["linear", "linear"];
  const m = cmsgs(d).join("\n");
  expect(m).toContain("curated.json: version must be 1");
  expect(m).toContain("services.sets[0] product: a set needs 2-8 items");
  expect(m).toContain("services.uses[1] track-work: duplicate id");
  expect(m).toContain("services.uses[0] track-work: linear is in the list twice");
});

test("curated: a kind may be left out", () => {
  const d = curated();
  delete d.identities;
  expect(cmsgs(d)).toEqual([]);
});

test("a category icon is an icon name, and may be left out", () => {
  const d: any = good();
  d.categories[0].icon = "credit-card";
  expect(msgs(d)).toEqual([]);
  d.categories[0].icon = "<svg>";
  expect(msgs(d).join()).toContain("icon of dev must be an icon name");
});

test("curated: a pick's line fits two lines of a card", () => {
  const d = curated();
  d.services.picks[0].why = "Agents file, update and close issues where your team already plans.";
  expect(cmsgs(d).join("\n")).toContain("services.picks[0] linear");
});
