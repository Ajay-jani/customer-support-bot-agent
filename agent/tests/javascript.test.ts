// Websites made with React, Next.js, Vue and the like, whose text is not always where plain HTML has it.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { loadWebsite } from "../src/connectors/website.ts";
import { discover, SetupError } from "../src/discover.ts";
import { parsePage } from "../src/html.ts";
import { inPlace } from "../src/streamed.ts";

const text = (html: string) => parsePage(html).sections.map((s) => `${s.heading}|${s.text}`).join("\n");
async function serve(pages: Record<string, string>, use: (address: string) => Promise<void>) {
  const s = createServer((q, r) => { const body = pages[q.url!] ?? pages["*"]; r.writeHead(body ? 200 : 404, { "content-type": "text/html" }).end(body); });
  await new Promise<void>((done) => s.listen(0, done));
  try { await use(`http://localhost:${(s.address() as { port: number }).port}`); } finally { s.closeAllConnections(); s.close(); }
}

// As Next.js 16 sends a page with loading.tsx.
const STREAMED = `<body><main><h1>Prices</h1><!--$?--><template id="B:0"></template><p>Loading the price list, please wait...</p><!--/$--><p>Ask us anything.</p></main>
<div hidden id="S:0"><template id="P:1"></template><!--$--><!--/$--></div><script>x</script><div hidden id="S:1"><div><h2>What does a garden cost?</h2><p>It costs 45000 rupees.</p></div></div>
<script>$RS=function(a,b){};$RS("S:1","P:1")</script><script>$RC=function(b,c){};$RC("B:0","S:0")</script></body>`;

test("text that React sends later is read where visitors see it", () => {
  assert.equal(text(STREAMED), "What does a garden cost?|It costs 45000 rupees.\nAsk us anything.");
  assert.equal(parsePage(STREAMED).waiting, false);
});
test("streamed parts inside each other, and a loading text with a finished block in it", () => {
  const page = `<main><!--$?--><template id="B:0"></template><i>wait <!--$-->a<!--/$--> b</i><!--/$--><p>end</p></main><div hidden id="S:0"><p>one</p><!--$?--><template id="B:1"></template>later<!--/$--></div><div hidden id="S:1"><p>two</p></div><script>$RC("B:0","S:0");$RC("B:1","S:1")</script>`;
  assert.equal(text(page), "|one\ntwo\nend");
});
test("odd or hostile streaming marks lose nothing and do not hang", () => {
  const plain = "<main><p>Hello there.</p></main>";
  assert.equal(inPlace(plain), plain);
  assert.match(text(`${plain}<script>$RC("B:9","S:9")</script>`), /Hello there/);
  assert.match(text(`${plain}<div hidden id="S:0"><div>never closed<script>$RC("B:0","S:0")</script>`), /Hello there/);
  // Two parts that name each other.
  assert.ok(inPlace(`<template id="B:0"></template><div hidden id="S:0"><template id="B:1"></template></div><div hidden id="S:1"><template id="B:0"></template></div><script>$RC("B:0","S:0");$RC("B:1","S:1")</script>`));
  const began = Date.now();
  inPlace(`<div hidden id="S:0">${"<div>".repeat(200_000)}<script>$RC("B:0","S:0")</script>`);
  inPlace(Array.from({ length: 20_000 }, (_, i) => `<template id="B:${i}"></template><div hidden id="S:${i}"><div></div><script>$RC("B:${i}","S:${i}")</script>`).join(""));
  inPlace(Array.from({ length: 20_000 }, (_, i) => `<!--$?--><template id="B:${i}"></template><div hidden id="S:${i}"></div><script>$RC("B:${i}","S:${i}")</script>`).join(""));
  assert.ok(Date.now() - began < 1000, `took ${Date.now() - began} ms`);
});
test("a loading message is never kept as an answer, ordinary sentences are", () => {
  const page = parsePage("<main><h1>Care</h1><p>Loading the plan for your garden, one moment please...</p></main>");
  assert.deepEqual([page.sections, page.waiting], [[], true]);
  for (const t of ["Loading and unloading is included.", "Please wait 24 hours before washing.", "One moment of care saves a plant."]) assert.equal(text(`<main><p>${t}</p></main>`), `|${t}`);
});
test("closed accordions without their answer are noticed, unless the answer is published elsewhere", () => {
  const closed = '<main><h1>FAQ</h1><h3><button aria-expanded="false">Do you plant trees?</button></h3><button aria-expanded="false">Is it free?</button></main>';
  assert.deepEqual(parsePage(closed).unopened, ["Do you plant trees?", "Is it free?"]);
  const data = `<script type="application/ld+json">${JSON.stringify({ "@type": "FAQPage", mainEntity: [{ name: "Is it free?", acceptedAnswer: { text: "Yes, it is." } }] })}</script>`;
  assert.deepEqual(parsePage(closed + data).unopened, ["Do you plant trees?"]);
  assert.deepEqual(parsePage('<main><button aria-expanded="false">Is it free?</button><div hidden>Yes.</div><button aria-expanded="false">Menu</button></main>').unopened, []);
});
test("a site drawn by JavaScript is named as such, not blamed on robots.txt", async () => {
  await serve({ "*": '<!doctype html><title>Kites</title><div id="root"></div><script src="/app.js"></script>' }, async (at) => {
    await assert.rejects(discover(at), (e) => e instanceof SetupError && /JavaScript/.test(e.message) && !/robots/.test(e.message));
  });
});
test("the owner hears about pages that are only partly readable", async () => {
  const long = "<p>We design and plant gardens for homes and offices in Pune.</p>";
  await serve({ "/": `<main>${long}<a href="/a">a</a><a href="/b">b</a><a href="/c">c</a></main>`, "/a": `<main>${long}<p>Loading...</p></main>`, "/b": `<main>${long}<button aria-expanded="false">Is it free?</button></main>`, "/c": `<section>${long}</section><div id="root"></div><script src="/app.js"></script>` }, async (at) => {
    const { notes, docs } = await loadWebsite({ type: "website", start: at });
    assert.ok(notes.some((n) => /1 of 4 pages load part of their text later/.test(n))); assert.ok(notes.some((n) => /1 questions in closed accordions/.test(n))); assert.ok(notes.some((n) => /1 of 4 pages have almost no text/.test(n)));
    assert.ok(!JSON.stringify(docs).includes("Loading"));
  });
});
