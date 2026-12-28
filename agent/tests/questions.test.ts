// Defects found by asking what real visitors ask, and by reading less friendly sources.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { test } from "node:test";
import { AiChain } from "../src/ai.ts";
import { answer } from "../src/answer.ts";
import { parseConfig } from "../src/config.ts";
import { loadJson } from "../src/connectors/json.ts";
import { loadWebsite } from "../src/connectors/website.ts";
import { redact, smallTalk } from "../src/guard.ts";
import { Knowledge } from "../src/knowledge.ts";

async function serve<T>(reply: (q: IncomingMessage, r: ServerResponse) => void, use: (address: string) => Promise<T>): Promise<T> {
  const s = createServer(reply);
  await new Promise<void>((done) => s.listen(0, done));
  try { return await use(`http://localhost:${(s.address() as { port: number }).port}`); } finally { s.closeAllConnections(); s.close(); }
}

test("a question about chat agents is a question, not a wish to talk to a person", () => {
  for (const q of ["How much does a chat agent cost?", "Do you build chat support bots?", "Can you build a live chat agent for my shop?", "Do you make AI that can talk like a person?", "Can the bot talk to our support staff?", "Can your AI chat with someone in Hindi?"]) assert.equal(smallTalk(q), null, q);
  for (const q of ["can I talk to a real person", "I want to speak with someone", "chat with support", "connect me to an agent", "get me a human", "I don't want AI, let me talk to a person", "talk directly to a human", "live chat support", "agent please"]) assert.equal(smallTalk(q), "human", q);
});

test("dates stay in a question, phone and card numbers do not", () => {
  for (const q of ["Are you open on 25-12-2026?", "Is 2026-12-25 a holiday?", "from 1.5.2026 to 10.5.2026", "on 25-12-2026 at 10:30"]) assert.equal(redact(q), q);
  for (const q of ["98765-43210", "+25-12-2026", "25-12-2026-5555", "2026-13-45", "4111 1111 1111 1111", "080-25-12-2026", "98 25-12-2026"]) assert.match(redact(q), /\[number removed\]/, q);
});

test("the address is answered with a place, not with a sentence that has the word 'location'", async () => {
  const config = parseConfig({ siteName: "Acme", siteUrl: "http://a.test", contact: { url: "http://a.test/contact" }, sources: [{ type: "website", start: "http://a.test" }] }, ".");
  const doc = (url: string, title: string, heading: string, text: string) => ({ title, url: `http://a.test${url}`, kind: "page", sections: [{ heading, text }] });
  const wrong = doc("/wordpress", "WordPress", "Change a location", "A location update is one change, in one place.");
  const say = async (docs: any[], q: string) => { const k = new Knowledge(config); k.use([{ docs, notes: [] }]); return answer(q, [], k, config, new AiChain([])); };
  assert.match((await say([wrong, doc("/contact", "Contact us", "Office", "1305, Wings Bay, 150 Feet Ring Rd, Rajkot 360004")], "What is your address?")).text, /Ring Rd/);
  assert.equal((await say([wrong], "What is your address?")).kind, "unknown");
});

test("an API that gives fewer items than asked for is still read to the end", async () => {
  const read = (total: number, most: number, size: number, after: "empty" | "error" | "same" = "empty") => serve((q, r) => {
    const p = new URL(q.url!, "http://x").searchParams, from = after === "same" ? 0 : Number(p.get("skip")), n = Math.max(0, Math.min(most, Number(p.get("take")), total - from));
    if (!n && after === "error") r.statusCode = 400;
    r.end(JSON.stringify(Array.from({ length: n }, (_, i) => ({ t: `T${from + i}`, b: "text", u: `/${from + i}` }))));
  }, async (from) => (await loadJson({ type: "json", from, title: "{t}", body: ["{b}"], url: "{u}", paging: { offset: "skip", limit: "take", size } }, "http://x.test")).docs.length);
  assert.equal(await read(250, 100, 200), 250);
  assert.equal(await read(250, 1000, 100), 250);
  assert.equal(await read(200, 1000, 100), 200);
  assert.equal(await read(30, 1000, 100, "error"), 30);
  assert.equal(await read(30, 1000, 100, "same"), 30);
  assert.equal(await read(0, 1000, 100), 0);
});

test("a sitemap that wraps its addresses in CDATA is read", async () => {
  const pages = await serve((q, r) => {
    if (q.url === "/sitemap.xml") return void r.end(`<urlset><url><loc> <![CDATA[http://${q.headers.host}/hidden]]> </loc></url><url><loc>http://${q.headers.host}/plain</loc></url></urlset>`);
    r.writeHead(q.url === "/robots.txt" ? 404 : 200, { "content-type": "text/html" }).end(`<main><p>${q.url} ${"Lamps made by hand. ".repeat(10)}</p></main>`);
  }, async (start) => (await loadWebsite({ type: "website", start })).docs.map((d) => new URL(d.url).pathname));
  assert.deepEqual(pages, ["/", "/hidden", "/plain"]);
});
