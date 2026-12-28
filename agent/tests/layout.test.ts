// The same facts in the many kinds of HTML that real websites have. "npm run test:layouts" asks questions about them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toChunks } from "../src/documents.ts";
import { parsePage } from "../src/html.ts";
import { SearchIndex } from "../src/search.ts";
import { passage, verify } from "../src/verify.ts";

const read = (html: string) => toChunks([{ title: "T", url: "http://x/", kind: "page", sections: parsePage(html).sections }]).map((c) => passage(c).replace(/\n/g, " / "));
const same = (html: string, ...want: string[]) => assert.deepEqual(read(html), want.map((w) => `T / ${w}`));

test("a table row says what its values are, and says it alone", () => {
  same("<main><table><tr><th>Cold</th><th>Flu</th></tr><tr><td>Slow</td><td>Fast</td></tr></table></main>", "Cold: Slow | Flu: Fast");
  same("<main><table><thead><tr><td></td><td>Basic</td><td>Pro</td></tr></thead><tr><th>Users</th><td>5</td><td></td></tr></table></main>", "Users | Basic: 5");
});
test("tables without a plain row of names stay as they are", () => {
  same("<main><table><tr><th>Width</th><td>140 cm</td></tr><tr><th>Height</th><td>70 cm</td></tr></table></main>", "Width | 140 cm / Height | 70 cm");
  same('<main><table><tr><th>A</th><th>B</th></tr><tr><td colspan="2">Closed</td></tr></table></main>', "A | B / Closed");
  assert.match(read("<main><table><tr><td><h2>Rooms</h2><p>Big</p><table><tr><td>1</td></tr></table></td><td>x</td></tr></table></main>").join(), /Rooms \/ Big/);
});
test("a small heading keeps the heading above it, but not one that is finished", () => {
  same("<main><h2>Paris</h2><h3>Hours</h3><p>9 to 5</p><h2>Rome</h2><h3>Hours</h3><p>8 to 4</p></main>", "Paris / Hours / 9 to 5", "Rome / Hours / 8 to 4");
  same("<main><h2>Parking</h2><p>It is free.</p><details><summary>Pets?</summary>Dogs only.</details></main>", "Parking / It is free.", "Pets? / Dogs only.");
  same("<main><h2>Returns</h2><details><summary>Who pays?</summary>We do.</details></main>", "Returns / Who pays? / We do.");
});
test("a link goes to the right one of two equal headings", () => {
  const chunks = toChunks([{ title: "T", url: "http://x/", kind: "page", sections: parsePage("<main><h2>Paris</h2><h3>Hours</h3><p>9</p><h2>Rome</h2><h3>Hours</h3><p>8</p><h3>Parking</h3><p>No</p></main>").sections }]);
  assert.deepEqual(chunks.map((c) => c.at), ["Paris", "Rome", undefined]);
});
test("boxes side by side are separate words, one word in many boxes stays one", () => {
  same("<main><span>18</span><span>Engineers</span></main>", "18 Engineers");
  same("<main><span>Width</span><span>140 cm</span></main>", "Width 140 cm");
  same("<main><span>H</span><span>e</span><span>l</span><span>lo</span> on the <span>1</span><span>st</span>, <a>km</a><sup>2</sup>, <span>₹</span><span>499</span></main>", "Hello on the 1st, km2, ₹499");
});
test("bold lines are headings when a page uses them that way, never prices or emphasis", () => {
  same("<main><p><b>Refunds</b></p><p>In 7 days.</p><p><b>Damage</b></p><p>Send a photo.</p></main>", "Refunds / In 7 days.", "Damage / Send a photo.");
  same("<main><p>Basic</p><p><b>₹499</b></p><p>5 users</p><p>Pro</p><p><b>₹999</b></p><p>9 users</p></main>", "Basic / ₹499 / 5 users / Pro / ₹999 / 9 users");
  same("<main><p>Yes.</p><p><b>Please note</b></p><p>Not on Sunday.</p></main>", "Yes. / Please note / Not on Sunday.");
});
test("tabs name their panels", () => {
  same('<main><button role="tab" id="a">Care</button><button role="tab" id="b">Warranty</button><div role="tabpanel" aria-labelledby="a">By hand.</div><div role="tabpanel" aria-labelledby="b" hidden>Three years.</div><p>Bye.</p></main>', "Care / By hand.", "Warranty / Three years.", "Bye.");
});
test("pictures: facts are read, file names and decoration are not", () => {
  same('<main><img alt="20% off all sarees until 15 November"><img alt="IMG_2034 final version"><img alt="Smiling woman at a desk"><img alt="20% off all sarees until 15 November"></main>', "20% off all sarees until 15 November");
});
test("the footer: facts, no menu and no copyright", () => {
  const { sections, footer } = parsePage('<main><p>Hello.</p></main><footer><a href="/2024">News 2024</a><p>14 Ring Road, Surat 395002</p><a href="tel:+91261">+91 261</a><p>© 2026 Shop</p></footer>');
  assert.equal(sections.length, 1); assert.deepEqual(footer, [{ heading: "Address and contact", text: "14 Ring Road, Surat 395002\n+91 261" }]);
  // Without a main part, and a footer that belongs to an article.
  assert.equal(parsePage("<p>Hello.</p><footer>14 Ring Road</footer>").sections.length, 1);
  assert.match(read("<main><article><p>Text.</p><footer>Written by Ana</footer></article></main>").join(), /Written by Ana/);
});
test("a banner in the main part does not hide the rest, a short page does not pull in the rest", () => {
  same("<main><h1>School</h1></main><section><h2>Admissions</h2><p>They open on 5 January and close on 20 February.</p></section>", "Admissions / They open on 5 January and close on 20 February.");
  same("<main><p>Our office is at 12 Lake Road, open from 10 to 18.</p></main><div>We use cookies to improve your visit.</div>", "Our office is at 12 Lake Road, open from 10 to 18.");
});
test("opening hours and address from the data for search engines", () => {
  const data = (o: object) => `<main><script type="application/ld+json">${JSON.stringify(o)}</script></main>`;
  same(data({ "@type": "Dentist", address: { streetAddress: "8 Fort Street", addressLocality: "Pune" }, openingHoursSpecification: [{ dayOfWeek: "https://schema.org/Monday", opens: "09:00:00", closes: "17:00:00" }, { dayOfWeek: "Sunday", opens: "00:00", closes: "00:00" }] }), "Address and opening hours / Address: 8 Fort Street, Pune / Opening hours: Monday 09:00 to 17:00");
  same(data({ "@type": "Store", openingHours: ["Mo-Fr 09:00-17:00"], address: null }), "Address and opening hours / Opening hours: Mo-Fr 09:00-17:00");
  assert.deepEqual(read(data({ address: [null], openingHoursSpecification: "x" })), []);
});
test("steps stay together, numbered chapters do not", () => {
  same("<main><h2>How it works</h2><h3>Step 1</h3><p>Call us.</p><h3>Step 2</h3><p>We visit.</p></main>", "How it works / Step 1: Call us. / Step 2: We visit.");
  assert.equal(read(`<main><h2>1. Use</h2><p>${"Long text. ".repeat(60)}</p><h2>2. Refunds</h2><p>${"More text. ".repeat(60)}</p></main>`).length, 2);
});
test("no reading mark is ever left in the text, also from a page that contains one", () => {
  assert.doesNotMatch(JSON.stringify(parsePage("<main><b>a<td>x\u0004y</b><table><tr><b>q</table><h2>z\u0001</h2><tr><td>1<h3>b</h3><b>c</main>").sections), /\\u000[1-5]/);
});
test("a whole sentence of two words proves something, two words out of a sentence do not", () => {
  const chunks = toChunks([{ title: "T", url: "http://x/", kind: "page", sections: [{ heading: "", text: "Monday to Saturday, 10:00 to 19:30. Sunday closed. Our garden is closed in winter." }] }]);
  const check = (quote: string, answer: string) => verify({ answerable: true, answer, quotes: [{ id: "E1", quote }] }, "Are you open on Sunday?", chunks, new SearchIndex(chunks), true);
  assert.notEqual(typeof check("Sunday closed", "No, we are closed on Sunday."), "string");
  assert.equal(check("is closed", "No, we are closed on Sunday."), "no genuine quotation");
});
