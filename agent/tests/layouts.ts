// "npm run test:layouts": small websites that say the same kind of things in very different HTML, as real ones do.
// Add "-- --ai" to ask the real AI as well: about 20 free calls.
// For each question: is the fact, together with what it belongs to, in one passage the AI gets? And is a reply without AI right?
import { createServer } from "node:http";
import { AiChain, teamFromEnv } from "../src/ai.ts";
import { answer } from "../src/answer.ts";
import { parseConfig } from "../src/config.ts";
import { loadWebsite } from "../src/connectors/website.ts";
import { Knowledge } from "../src/knowledge.ts";
import { passage } from "../src/verify.ts";

/** Question, what one passage must contain, what a right reply says, and what no reply may say. */
type Ask = [question: string, needs: RegExp[], reply: RegExp, wrong?: RegExp];
const intro = "<p>We are a family business that has been looking after customers in Gujarat for many years.</p>";
const LAYOUTS: Record<string, { html: string; asks: Ask[] }> = {
  "cards made of plain boxes": { html: `<div><div class="card"><div>Basic plan</div><div><span>₹</span><span>499</span><span>/month</span></div><div>Up to 5 users</div></div><div class="card"><div>Business plan</div><div><span>₹</span><span>1,999</span><span>/month</span></div><div>Up to 60 users</div></div></div>`,
    asks: [["How much is the Business plan?", [/Business plan/, /₹ ?1,999 ?\/ ?month/], /1,999/]] },
  "numbers and labels side by side": { html: `<main>${intro}<div class="stats"><div><span>250</span><span>Projects</span></div><div><span>18</span><span>Engineers</span></div></div></main>`, asks: [["How many engineers do you have?", [/\b18 ?\n?Engineers/], /\b18\b/]] },
  "a table that compares plans": { html: `<main><h1>Plans</h1><table><thead><tr><th></th><th>Basic</th><th>Pro</th></tr></thead><tbody><tr><td>Users</td><td>5</td><td>50</td></tr><tr><td>Storage</td><td>10 GB</td><td>2 TB</td></tr></tbody></table></main>`,
    asks: [["How much storage does the Pro plan have?", [/Pro: 2 TB/], /2 TB/, /10 GB(?!.*2 TB)/s]] },
  "a price list table": { html: `<main><h1>Treatments</h1><table><tr><th>Treatment</th><th>Duration</th><th>Price</th></tr><tr><td>Deep massage</td><td>60 minutes</td><td>₹2,500</td></tr><tr><td>Facial</td><td>45 minutes</td><td>₹1,800</td></tr></table></main>`,
    asks: [["How long does a facial take?", [/Treatment: Facial \| Duration: 45 minutes/], /45 min/, /60 minutes/], ["What is the price of a deep massage?", [/Deep massage.*₹2,500/], /2,500/]] },
  "branches with the same small headings": { html: `<main><h1>Branches</h1><h2>Surat</h2><h3>Timings</h3><p>Open 10 am to 6 pm.</p><h3>Parking</h3><p>Street parking only.</p><h2>Rajkot</h2><h3>Timings</h3><p>Open 9 am to 9 pm.</p><h3>Parking</h3><p>Free parking behind the building.</p></main>`,
    asks: [["What are the timings in Rajkot?", [/Rajkot/, /9 am to 9 pm/], /9 am (to|until) 9 pm/, /10 am to 6 pm/], ["Is there parking in Surat?", [/Surat/, /Street parking/], /street parking/i, /behind the building/]] },
  "a team of name cards": { html: `<main><h1>About</h1>${intro}<h2>Our team</h2><h3>Nisha Rao</h3><p>Lead designer</p><h3>Dev Patel</h3><p>Head of support</p></main>`, asks: [["Who is on your team?", [/Our team\nNisha Rao\nLead designer/], /Nisha Rao.*Dev Patel/s], ["Who is the head of support?", [/Dev Patel/, /Head of support/], /Dev Patel|Head of support/]] },
  "details only in the footer": { html: `<main><h1>Home</h1>${intro}</main><footer><p>Visit us: 14 Ring Road, Rajkot 360005</p><p>Monday to Saturday, 10:00 to 19:30. Sunday closed.</p><a href="/x">Privacy</a><p>© 2026</p></footer>`,
    asks: [["Where is your office?", [/14 Ring Road/], /14 Ring Road/], ["Are you open on Sunday?", [/Sunday closed/], /closed/i]] },
  "words inside a picture": { html: `<main><h1>Offers</h1>${intro}<img src="a.jpg" alt="Diwali offer: 20% off all sarees until 15 November"><img src="logo.png" alt="logo"><img src="b.jpg" alt="IMG_2034.jpg"></main>`, asks: [["What is the Diwali offer?", [/20% off all sarees/], /20%/]] },
  "bold text instead of headings": { html: `<main><h1>Policies</h1><p><strong>Refunds</strong></p><p>Money is returned within 7 days.</p><p><b>Damaged items</b></p><p>Send a photo within 48 hours.</p></main>`, asks: [["How long do refunds take?", [/Refunds/, /7 days/], /7 days/, /48 hours/], ["What about damaged items?", [/Damaged items/, /48 hours/], /48 hours/]] },
  "tabs": { html: `<main><h1>Blue Kettle</h1><div role="tablist"><button role="tab" id="t1" aria-controls="p1">Care</button><button role="tab" id="t2" aria-controls="p2">Warranty</button></div><div role="tabpanel" id="p1" aria-labelledby="t1"><p>Wash by hand with warm water.</p></div><div role="tabpanel" id="p2" aria-labelledby="t2" hidden><p>Covered for three years.</p></div></main>`,
    asks: [["What is the warranty on the Blue Kettle?", [/Warranty/, /three years/], /three years|3 years/, /Wash by hand/]] },
  "headings that are not heading tags": { html: `<main><div role="heading" aria-level="2">Delivery</div><p>Orders arrive in 4 days.</p><div role="heading" aria-level="2">Payment</div><p>We accept UPI and cards.</p></main>`, asks: [["How long does delivery take?", [/Delivery/, /4 days/], /4 days/, /UPI/]] },
  "web components": { html: `<main><h1>Shop</h1><info-card><template shadowrootmode="open"><style>p{color:red}</style><p>Gift wrapping costs ₹80 per item.</p></template></info-card></main>`, asks: [["How much is gift wrapping?", [/₹80/], /₹80/]] },
  "a main part that holds only the banner": { html: `<main><h1>Green Valley School</h1></main><section><h2>Admissions</h2><p>Admissions for class 1 open on 5 January and close on 20 February.</p></section>`, asks: [["When do admissions open?", [/5 January/], /5 January/]] },
  "facts only in the data for search engines": { html: `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Restaurant","name":"Tamarind","address":{"@type":"PostalAddress","streetAddress":"8 Fort Street","addressLocality":"Jamnagar","postalCode":"361001"},"openingHoursSpecification":[{"@type":"OpeningHoursSpecification","dayOfWeek":["Monday","Tuesday"],"opens":"12:00","closes":"22:00"}],"servesCuisine":"Gujarati"}</script><main><h1>Tamarind</h1>${intro}</main>`,
    asks: [["What is your address?", [/8 Fort Street/, /Jamnagar/], /8 Fort Street/], ["When are you open on Tuesday?", [/Tuesday/, /12:00/, /22:00/], /12:00.*22:00|12 ?pm.*10 ?pm/i]] },
  "a definition for every line": { html: `<main><h1>Oak Desk</h1><ul><li><span>Width</span><span>140 cm</span></li><li><span>Material</span><span>Solid oak</span></li></ul></main>`, asks: [["What is the width of the Oak Desk?", [/Width:? 140 cm/], /140 cm/]] },
  "steps": { html: `<main><h1>How to order</h1><ol><li><h3>Step 1</h3><p>Choose a cake.</p></li><li><h3>Step 2</h3><p>Pay half in advance.</p></li></ol></main>`, asks: [["How do I order?", [/How to order/, /Choose a cake/, /Pay half/], /cake.*half/is]] },
  "one long text without any headings": { html: `<div>${Array.from({ length: 12 }, (_, i) => `Our store number ${i + 1} opened in the year ${1990 + i} and sells furniture, lamps and kitchen tools.`).join(" ")} Exchanges are possible for 21 days with the bill.<br><br>${"We love good wood and honest work. ".repeat(12)}</div>`, asks: [["For how long are exchanges possible?", [/21 days/], /21 days/]] },
};

const verbose = process.argv.includes("--verbose"), withAi = process.argv.includes("--ai");
const ai = new AiChain(withAi ? teamFromEnv() : [], { waitMs: 12_000 });
let known = 0, right = 0, wrong = 0, total = 0;
async function look(name: string, html: string, asks: Ask[]) {
  const server = createServer((_q, r) => void r.writeHead(_q.url === "/" ? 200 : 404, { "content-type": "text/html" }).end(`<!doctype html><title>${html.match(/<h1>(.*?)</)?.[1] ?? "Welcome"}</title><nav><a href="/">Home</a></nav>${html}`));
  await new Promise<void>((done) => server.listen(0, done));
  const start = `http://localhost:${(server.address() as { port: number }).port}/`;
  const config = parseConfig({ siteName: "Test", siteUrl: start, contact: { url: `${start}contact` }, sources: [{ type: "website", start }] }, "."), k = new Knowledge(config);
  const loaded = await loadWebsite({ type: "website", start }).catch((e) => ({ docs: [], notes: [String(e)] }));
  k.use([loaded]);
  if (verbose) console.log(`\n${name}\n${k.index.chunks.map((c) => `   > ${passage(c).replace(/\n/g, " / ").slice(0, 300)}`).join("\n")}`);
  for (const [q, needs, reply, no] of asks) {
    total++;
    const has = k.index.search(q).some((h) => needs.every((n) => n.test(passage(h.chunk)))), r = await answer(q, [], k, config, ai);
    const said = r.kind !== "answer" ? "unknown" : reply.test(r.text) && !no?.test(r.text) ? "right" : "wrong";
    if (has) known++; if (said === "right") right++; if (said === "wrong") wrong++;
    console.log(`${has ? "ok     " : "MISSING"} ${withAi ? "with" : "without"} AI: ${said.padEnd(7)} ${name}: ${q}${verbose || said === "wrong" || (withAi && said === "unknown") ? `\n        ${r.text.replace(/\n/g, " / ").slice(0, 200)}` : ""}`);
  }
  server.closeAllConnections(); server.close();
}
// A few at a time: free AI plans allow only so many questions a minute.
const all = Object.entries(LAYOUTS);
for (let i = 0; i < all.length; i += 4) await Promise.all(all.slice(i, i + 4).map(([name, { html, asks }]) => look(name, html, asks)));
console.log(`\n${known} of ${total} facts reach the AI with what they belong to. ${withAi ? "With" : "Without"} AI: ${right} right, ${wrong} wrong, ${total - right - wrong} "I don't know".`);
process.exit(known === total && !wrong ? 0 : 1);
