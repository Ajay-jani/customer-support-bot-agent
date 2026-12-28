// "What is your address?" and "lamps from 2000 to 4000": two questions customers ask in many ways.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asksForAddress } from "../src/address.ts";
import { AiChain } from "../src/ai.ts";
import { answer } from "../src/answer.ts";
import { answerFromCatalogue } from "../src/catalogue.ts";
import { parseConfig } from "../src/config.ts";
import { redact } from "../src/guard.ts";
import { Knowledge } from "../src/knowledge.ts";

const config = parseConfig({ siteName: "Acme", siteUrl: "http://a.test", contact: { url: "http://a.test/contact" }, sources: [{ type: "website", start: "http://a.test" }] }, ".");
const page = (url: string, title: string, ...sections: [string, string][]) => ({ title, url: `http://a.test${url}`, kind: "page", sections: sections.map(([heading, text]) => ({ heading, text })) });
const ask = (docs: any[], q: string) => { const k = new Knowledge(config); k.use([{ docs, notes: [] }]); return answer(q, [], k, config, new AiChain([])); };
const RAJKOT = "1305, Wings Bay, 150 Feet Ring Rd, Rajkot, Gujarat 360004, India";
const wrong = page("/wordpress", "WordPress", ["Change a location", "A location update is one change, in one place."]);
const contact = page("/contact", "Contact us", ["Office", RAJKOT], ["Hours", "Monday to Friday, 9 to 6."]);
const legal = page("/terms", "Terms", ["Contact", `Acme Ltd, ${RAJKOT}. Phone: +91 80000 00000.`]);

test("the address is given, however it is asked", async () => {
  for (const q of ["What is your address?", "whats ur address", "address please", "office address", "Where are you located?", "Where is your office?", "What is Acme's address?", "where is Acme located", "aapka office kaha hai", "office ka address kya hai", "Can I have your full postal address?"]) {
    const r = await ask([wrong, legal, contact], q);
    assert.equal(r.text, RAJKOT, q);
    assert.equal(r.sources[0].url, "http://a.test/contact", q);
  }
});

test("other questions with the word address are left alone", () => {
  for (const q of ["What is your email address?", "How do I change my address?", "Can I ship to another address?", "What is your web address?", "Where is your office in Pune?", "delivery address", "Where is my order?", "what is the address of my server"]) assert.equal(asksForAddress(q, "Acme"), false, q);
});

test("a passage about the customer's address, or a location, is not the answer", async () => {
  const returns = page("/returns", "Returns", ["How to return", "We collect it from your address, and collection costs 150."]);
  assert.equal((await ask([returns], "What is your address?")).kind, "unknown");
  assert.equal((await ask([wrong], "How do I change my address?")).kind, "unknown");
  assert.equal((await ask([page("/web", "Web", ["Will we lose visitors if we change?", "Not if the change is planned. We list every old address and send it to the new page."])], "How do I change my address?")).kind, "unknown");
  assert.match((await ask([wrong, page("/account", "Your account", ["Change your address", "Open Account, then Addresses, and choose Edit."])], "How do I change my address?")).text, /choose Edit/);
});

test("two offices are both given, and no address means no answer", async () => {
  const both = await ask([page("/contact", "Contact us", ["Rajkot office", RAJKOT], ["London office", "14 Harbour Street, London SE1 4AB"]), legal], "What is your address?");
  assert.deepEqual(both.text.split("\n").sort(), ["London office: 14 Harbour Street, London SE1 4AB", `Rajkot office: ${RAJKOT}`]);
  assert.equal((await ask([wrong], "What is your address?")).kind, "unknown");
  // The address of a customer's project is not the company's own.
  assert.equal((await ask([page("/work", "Our work", ["A new shop front", "We refitted 22 Mill Road, Leeds LS1 4AB."])], "What is your address?")).kind, "unknown");
});

const lamp = (title: string, price: number) => ({ title, url: `/${title}`, kind: "lamp", currency: "₹", price, sections: [] }) as any;
const lamps = [lamp("Kulfi", 1450), lamp("Clip", 1900), lamp("Signal", 3200), lamp("Tiffin", 4900), lamp("Tripod", 12500)];
const names = (q: string) => answerFromCatalogue(redact(q), lamps)?.docs.map((d) => d.title).join(" ") ?? null;

test("a price range is understood, however it is written", () => {
  for (const q of ["lamps from 2000 to 4000", "lamps between 2000 and 4000", "lamps 2000 to 4000", "lamps 2000-4000", "lamps ₹2,000 – ₹4,000", "lamps 2k-4k", "lamps 2-4k", "lamps between 2k-4k", "lamps between 2000 & 4000", "lamps from rs 2000 to rs 4000", "lamps from 4000 to 2000", "lamps from 2000 up to 4000", "lamps in the price range 2000 to 4000", "lamps 2000 to 4000 rupees"]) assert.equal(names(q), "Signal", q);
  assert.equal(names("cheapest lamp from 1500 to 5000"), "Clip");
});

test("numbers that are not a price range are not answered as one", () => {
  for (const q of ["2 to 4 lamps", "lamps from 2019 to 2021", "lamps 2700-4000k", "lamps 40-60 w", "lamps in 2-4 days", "lamps from 25-12-2026", "lamps 3 and 4", "lamps from 2000", "lamps from $20 to $40", "lamps under 50 dollars", "free delivery from 2000 to 4000", "open from 10 to 6"]) assert.equal(names(q), null, q);
});
