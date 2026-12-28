// "npm run test:js": the real chat in Chrome on sites that change pages with JavaScript. Needs nothing but Chrome.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { parseConfig } from "../src/config.ts";
import { start } from "../src/server.ts";

const SITE = 5400, AGENT = 4400, widget = `http://localhost:${AGENT}/widget.js`, dir = mkdtempSync(join(tmpdir(), "js-sites-"));
const classic = `<script src="${widget}" defer></script>`;
const draw = (hash: boolean) => `<div id="root"></div><script>const P={"/":["Kites","Hello"],"/pricing":["Pricing","A kite costs 700 rupees."],"/contact":["Contact","4 Hill Road"]};
  const draw=()=>{const p=P[${hash ? 'location.hash.slice(1)||"/"' : "location.pathname.replace('/app','')||'/'"}]||["Not found",""];root.innerHTML="<h1>"+p[0]+"</h1><h2>What does a kite cost?</h2><p>"+p[1]+"</p>"};addEventListener("${hash ? "hashchange" : "popstate"}",draw);draw();
  addEventListener("support-agent:navigate",e=>{if(${hash})return;e.preventDefault();history.pushState({},"",e.detail.url);draw()})</script>`;
const pages: Record<string, string> = { "/hash": draw(true) + classic, "/module": `<script type="module" src="${widget}"></script>`, "/import": `<script type="module">import "${widget}"</script>`, "/injected": `<script>const s=document.createElement("script");s.src="${widget}";document.head.append(s)</script>` };
const site = createServer((q, r) => void r.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><title>Kites</title>${pages[q.url!] ?? draw(false) + classic}`)).listen(SITE);

const agentFor = (page: string, contact: string) => {
  writeFileSync(join(dir, "faq.json"), JSON.stringify([{ q: "What does a kite cost?", a: "A kite costs 700 rupees.", u: page }]));
  return start(parseConfig({ siteName: "Kites", siteUrl: `http://localhost:${SITE}`, contact: { url: `http://localhost:${SITE}${contact}` }, sources: [{ type: "json", from: join(dir, "faq.json"), title: "{q}", body: ["{a}"], url: "{u}" }], dataDir: dir, vectors: false, port: AGENT }, "."), []);
};
const browser = await chromium.launch({ channel: "chrome" });
let failed = 0;
const check = (ok: unknown, what: string) => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"} ${what}`); };
const open = async (path: string) => {
  const p = await browser.newPage(); let loads = 0; p.on("load", () => loads++);
  await p.goto(`http://localhost:${SITE}${path}`); await p.locator("#support-agent .open").waitFor({ timeout: 5000 });
  const ask = async (q: string) => { await p.locator("#support-agent .open").click(); await p.locator("#support-agent #q").fill(q); await p.keyboard.press("Enter"); await p.locator("#support-agent .bot").last().waitFor(); };
  return { p, ask, loads: () => loads, at: () => p.url().replace(`http://localhost:${SITE}`, ""), title: () => p.locator("h1").textContent() };
};
let agent = await agentFor("/pricing", "/contact");
try {
  await Promise.all(["/module", "/import", "/injected"].map(async (path) => check(await open(path).then(() => true, () => false), `the chat appears when loaded as ${path.slice(1)}`)));
  { const s = await open("/"); await s.ask("What does a kite cost?"); await s.p.locator("#support-agent .src a").click(); await s.p.waitForTimeout(300);
    check(s.at() === "/pricing" && s.loads() === 1, "a source link opens without reloading");
    check(await s.p.evaluate(() => document.activeElement?.tagName) === "H2", "a site that shows the new page at once: the chat still goes to the words");
    await s.p.locator("#support-agent #q").fill("Can I talk to a human?"); await s.p.keyboard.press("Enter"); const contact = s.p.locator("#support-agent a.main").last(); await contact.waitFor(); await contact.click(); await s.p.waitForTimeout(300);
    check(s.at() === "/contact" && s.loads() === 1 && await s.p.locator("#support-agent .panel").isVisible(), "Contact a person opens without reloading, and the chat stays"); }
  { const s = await open("/"); await s.ask("What does a kite cost?"); const log = s.p.locator("#support-agent .log");
    await log.evaluate(async (e) => { for (let was = -1, still = 0; still < 15; await new Promise(requestAnimationFrame)) { still = e.scrollTop === was ? still + 1 : 0; was = e.scrollTop; } }); // the chat may still glide to the answer
    await log.evaluate((e) => { for (let i = 0; i < 40; i++) e.append(Object.assign(document.createElement("p"), { textContent: "line" })); e.scrollTop = 120; }); await s.p.waitForTimeout(100);
    // The new body holds a dead copy of the chat, as Turbo keeps in its saved pages.
    await s.p.evaluate(() => { const b = document.createElement("body"); b.innerHTML = '<h1>New</h1><div id="support-agent"></div>'; document.documentElement.replaceChild(b, document.body); }); await s.p.waitForTimeout(200);
    check(await s.p.locator("#support-agent").count() === 1 && await s.p.locator("#support-agent .panel").isVisible() && await log.evaluate((e) => e.scrollTop) === 120, "the page body is replaced: one chat, open, at the same place");
    await s.p.evaluate(() => { document.body.innerHTML = "<h1>Again</h1>"; }); await s.p.waitForTimeout(200); check(await s.p.locator("#support-agent .panel").isVisible(), "the body is emptied: the chat comes back");
    const tries = await s.p.evaluate(async () => { let n = 0; for (; n < 50; n++) { const h = document.querySelector("#support-agent"); if (!h) break; h.remove(); await new Promise((r) => setTimeout(r, 5)); } return n; });
    check(tries < 10, `a site that keeps removing the chat wins (after ${tries} times)`); }
  await agent.close(); agent = await agentFor("/pricing", "/#100%");
  { const s = await open("/"); const errors: string[] = []; s.p.on("pageerror", (e) => errors.push(e.message)); await s.ask("Can I talk to a human?"); await s.p.locator("#support-agent a.main").click(); await s.p.waitForTimeout(200);
    check(!errors.length, `a link that ends in "#100%" works (${errors.join() || "no errors"})`); }
  await agent.close(); agent = await agentFor("/hash#/pricing", "/hash#/contact");
  { const s = await open("/hash"); await s.ask("What does a kite cost?"); await s.p.locator("#support-agent .src a").click(); await s.p.waitForTimeout(400);
    check(s.at() === "/hash#/pricing" && await s.title() === "Pricing" && s.loads() === 1, `"#/pricing" addresses: the link opens that page (${s.at()})`);
    await s.p.locator("#support-agent .src a").click(); await s.p.waitForTimeout(200); check(s.at() === "/hash#/pricing" && s.loads() === 1, `"#/pricing" addresses: the same link again stays there`); }
} catch (e) { failed++; console.log(`FAIL ${(e as Error).message.slice(0, 500)}`); }
finally { await browser.close(); await agent.close(); site.closeAllConnections(); site.close(); rmSync(dir, { recursive: true, force: true }); }
console.log(failed ? `${failed} failed` : "all passed"); process.exit(failed ? 1 : 0);
