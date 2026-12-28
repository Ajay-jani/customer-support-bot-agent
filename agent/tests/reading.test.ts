// Defects found in review: how pages are read, which pages may be read, and when reading stops.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { loadWebsite } from "../src/connectors/website.ts";
import { parsePage } from "../src/html.ts";
import { Knowledge } from "../src/knowledge.ts";

const LONG = "We make lamps by hand in our own workshop and send them to every country in Europe. ".repeat(4);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `slow`: pages that answer later than the others. */
async function read(pages: Record<string, string>, { start = "/", robots = "", slow = [] as string[] } = {}) {
  const s = createServer(async (q, r) => {
    const path = q.url!.split("?")[0], port = (s.address() as { port: number }).port;
    if (slow.includes(path)) await wait(150);
    if (path === "/robots.txt") return void r.writeHead(200, { "content-type": "text/plain" }).end(robots);
    if (path === "/sitemap.xml") return void r.writeHead(200, { "content-type": "application/xml" }).end(Object.keys(pages).map((p) => `<loc>http://localhost:${port}${p}</loc>`).join(""));
    r.writeHead(pages[path] ? 200 : 404, { "content-type": "text/html" }).end(pages[path]);
  });
  await new Promise<void>((done) => s.listen(0, done));
  try { return (await loadWebsite({ type: "website", start: `http://localhost:${(s.address() as { port: number }).port}${start}` })).docs; }
  finally { s.closeAllConnections(); s.close(); }
}

const HOME = `<title>Home</title><main><p>${LONG}</p></main><footer>Address: 12 Mill Road, 38000 Lyon</footer>`;
const hasAddress = (docs: Awaited<ReturnType<typeof read>>) => docs.flatMap((d) => d.sections).filter((s) => /12 Mill Road/.test(s.text)).length;

test("the address in the footer is read once, however the first page is reached", async () => {
  assert.equal(hasAddress(await read({ "/": HOME })), 1);
  assert.equal(hasAddress(await read({ "/": HOME }, { start: "/?utm_source=mail#top" })), 1);
  const twin = `<link rel="canonical" href="/">${HOME}`;
  assert.equal(hasAddress(await read({ "/": twin, "/home": twin }, { slow: ["/"] })), 1);
});

test("robots.txt: rules for this agent by name replace the general ones", async () => {
  const count = async (robots: string) => (await read({ "/": HOME, "/lamps": `<main><p>${LONG} Lamps.</p></main>` }, { robots })).length;
  assert.equal(await count("User-agent: *\nDisallow: /\n\nUser-agent: site-support-agent\nDisallow:\n"), 2);
  assert.equal(await count("User-agent: site-support-agent\nDisallow: /lamps\n\nUser-agent: *\nDisallow:\n"), 1);
  assert.equal(await count("User-agent: *\nDisallow: /lamps\n"), 1);
  await assert.rejects(count("User-agent: *\nUser-agent: site-support-agent\nDisallow: /\n"), /no readable pages/);
});

test("bold loading text is left out and reported, and an empty bold tag leaves no empty line", () => {
  const page = parsePage(`<main><h2>Stock</h2><p><strong>Loading...</strong></p><p>${LONG}</p><p><b></b></p><p>End.</p></main>`);
  assert.equal(page.waiting, true);
  assert.equal(page.sections[0].text, `${LONG.trim()}\nEnd.`);
});

test("the menu button of a site is not a heading, an accordion's button is", () => {
  assert.equal(parsePage(`<body><header><button aria-expanded="false">Menu</button></header><p>${LONG}</p>`).sections[0].heading, "");
  assert.equal(parsePage(`<body><section><header><button aria-expanded="false">Do you ship?</button></header><p>Yes.</p></section>`).sections[0].heading, "Do you ship?");
});

test("an empty box on a full page does not make it a page drawn by JavaScript", () => {
  assert.equal(parsePage(`<body><p>${LONG}</p><div id="app"></div>`).drawn, false);
  assert.equal(parsePage(`<body><div id="app"></div><p>Contact us</p>`).drawn, true);
});

test("addresses of several branches say which branch they belong to", () => {
  const data = (...nodes: object[]) => parsePage(`<body><p>${LONG}</p><script type="application/ld+json">${JSON.stringify(nodes)}</script>`).sections.map((s) => s.heading).filter(Boolean);
  const paris = { "@type": "Store", name: "Paris shop", address: "1 Rue A" }, rome = { "@type": "Store", name: "Rome shop", address: "2 Via B" };
  assert.deepEqual(data(paris, rome), ["Paris shop: address and opening hours", "Rome shop: address and opening hours"]);
  assert.deepEqual(data(paris), ["Address and opening hours"]);
});

test("a website removed while it is being read is not read again", async () => {
  let asked = 0;
  const s = createServer(async (_, r) => { asked++; await wait(100); r.end('[{"t":"A","b":"text","u":"/a"}]'); });
  await new Promise<void>((done) => s.listen(0, done));
  const k = new Knowledge({ siteUrl: "http://x.test", refreshMinutes: 0.001, synonyms: [], sources: [{ type: "json", from: `http://localhost:${(s.address() as { port: number }).port}/`, title: "{t}", body: ["{b}"], url: "{u}" }] } as any);
  try {
    await k.refresh(); k.keepFresh(() => {});
    while (asked < 2) await wait(5);
    k.stop();
    await wait(500);
    assert.equal(asked, 2);
  } finally { k.stop(); s.closeAllConnections(); s.close(); }
});
