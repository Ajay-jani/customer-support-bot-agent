// HTML -> headed sections of plain text. Streaming, so a hostile or deeply nested page cannot exhaust the stack.
import { Parser } from "htmlparser2";
import { BOLD, BOLD_END, businessFacts, CELL, FOOTER_FACT, FOOTER_NOISE, PLACE, HEAD_CELL, MARKS, needsRoom, pictureText, ROW, splitAtBoldLines, tableToText } from "./layout.ts";
import { inPlace } from "./streamed.ts";
import { parsePrice, plain } from "./text.ts";

export interface Section { heading: string; anchor?: string; text: string; /** The heading above this one: "Paris" for the "Timings" of that branch. */ under?: string }
/** "data": from the part of the page written for search engines. */
type ParsedSection = Section & { data?: true; level?: number; /** The business or branch these facts are about. */ place?: string };
export interface Page {
  title: string;
  description: string;
  canonical?: string;
  noindex: boolean;
  sections: ParsedSection[];
  links: string[];
  /** The part of the page with frequently asked questions. */
  faq?: { heading: string; anchor?: string };
  /** What the bottom of the page says about the business. The same on every page, so the reader of the site keeps it once. */
  footer: Section[];
  /** A page whose main purpose is typing a password. */
  login: boolean;
  /** The browser draws this page: the HTML holds an empty frame, or almost nothing at all. */
  drawn: boolean;
  /** Part of the page still says "Loading...". That text is left out, because it answers nothing. */
  waiting: boolean;
  /** Questions in closed accordions whose answers are only added when a visitor opens them. */
  unopened: string[];
  products: { name: string; price: number | null; currency: string; text: string }[];
}

const SKIP = new Set(["script", "style", "noscript", "svg", "template", "iframe", "nav", "select", "textarea", "canvas", "video", "audio"]);
const BLOCK = new Set("address article aside blockquote br dd div dl dt figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main ol p pre section table tr ul summary details button label".split(" "));
const MAX_DEPTH = 1000;
class TooDeep extends Error {}
const HEADING = /^(h[1-6]|summary|dt)$/;
const FAQ_HEADING = /^(our |the )?(faqs?|frequently asked questions|common questions|popular questions|questions( (and|&) answers)?|q ?& ?a)[.:?]?$/i;

const WAITING = /^(?:(?:loading|please wait|one moment|just a moment)\b[^.!?]{0,120}(?:\.{3}|…)|loading|please wait)$/i;
/** The empty element that React, Vue, Next.js, Nuxt or Angular fills in the browser. */
const EMPTY_APP = /<(div|main)\b[^>]*\bid=["']?(?:root|app|__next|__nuxt|q-app)["']?[^>]*>\s*(?:<!--[^>]*-->\s*)?<\/\1>|<app-root[^>]*>\s*<\/app-root>/i;

const HAS_MAIN = /<main[\s>]|role=["']main["']/i;
const lengthOf = (sections: Section[]) => sections.reduce((n, s) => n + s.text.length, 0);

export function parsePage(html: string): Page {
  html = inPlace(html);
  if (!HAS_MAIN.test(html)) return read(html, false);
  const page = read(html, true), length = lengthOf(page.sections);
  if (length >= 200) return page;
  // Some sites put only the banner in the main part, and everything else below it.
  const whole = read(html, false);
  return lengthOf(whole.sections) > (length < 40 ? 40 : 3 * length + 100) ? whole : page;
}

function read(html: string, hasMain: boolean): Page {
  const page: Page = { title: "", description: "", noindex: false, sections: [], footer: [], links: [], products: [], login: false, drawn: false, waiting: false, unopened: [] };
  let skip = 0, inMain = hasMain ? 0 : 1, inTitle = false, jsonLd: string | null = null;
  let heading = "", headingAnchor: string | undefined, headingTag = "", anchor: string | undefined, body = "", password = false, folded = false;
  let level = 1, foot = 0, menu = 0, table = -1, tables = 0, simple = false, inHead = false, beside: "" | "closed" | "opened" = "";
  const tabs = new Map<string, string>(), pictures = new Set<string>();
  let tail = ""; // the last few letters, to see whether two boxes need room between them
  let tab: { ids: string[]; text: string } | null = null;
  // One entry per open tag, so that a closing tag undoes exactly what its opening tag did.
  const stack: { name: string; skipped: boolean; main: boolean; heading: boolean; foot: boolean; menu: boolean; tab: boolean; panel: boolean }[] = [];
  const used = () => skip === 0 && (inMain > 0 || foot > 0);
  /** The button there opens the menu of the site. It is not the heading of the text that follows. */
  const inPageHeader = () => stack.some((o) => o.name === "header") && !stack.some((o) => o.name === "section" || o.name === "article");

  const flush = () => {
    // Bold text still has its marks here: "Loading..." may be bold, and an empty <strong> is not a line.
    const bare = (l: string) => l.replace(MARKS, "").trim();
    const lines = tidy(body.replace(/[\u0002\u0003]/g, " | ").replace(/\u0001/g, "\n")).split("\n").filter(bare), text = lines.filter((l) => !WAITING.test(bare(l))).join("\n");
    if (text.length < lines.join("\n").length) page.waiting = true;
    if (folded && !text && heading.trim().endsWith("?")) page.unopened.push(tidy(heading).replace(/\n/g, " "));
    const section = { heading: tidy(heading).replace(/\n/g, " "), anchor: headingAnchor, level };
    // Some shops keep a whole policy at the bottom of the page. That is content, not a footer.
    if (foot && !(section.heading && text.length > 300)) {
      const facts = text.replace(MARKS, "").split("\n").filter((l) => FOOTER_FACT.test(l) && !FOOTER_NOISE.test(l)).join("\n");
      if (facts) page.footer.push({ heading: section.heading || (PLACE.test(facts) ? "Address and contact" : ""), text: facts });
    } else if (text || section.heading) {
      const parts = splitAtBoldLines(text);
      page.sections.push({ ...section, text: (parts ? parts[0].text : text).replace(MARKS, "") });
      for (const p of parts?.slice(1) ?? []) page.sections.push({ ...section, ...p, level: 8 });
    }
    body = "";
    table = -1;
    folded = false;
  };

  const parser = new Parser({
    onopentag(name, attrs) {
      const isMain = hasMain && (name === "main" || attrs.role === "main");
      // Text no visitor can see must not be quoted to one. Closed accordions use the hidden attribute instead and are kept.
      const skipped = (SKIP.has(name) && !("shadowrootmode" in attrs)) || /(display:\s*none|visibility:\s*hidden)/i.test(attrs.style ?? "");
      const isFoot = !foot && skip === 0 && (hasMain ? inMain === 0 : true) && (name === "footer" ? !stack.some((o) => o.name === "article" || o.name === "section") : attrs.role === "contentinfo" || (hasMain && /(^|\s)(site-|page-|main-)?footer(\s|$)/i.test(`${attrs.id ?? ""} ${attrs.class ?? ""}`)));
      // An accordion's button is the question; the panel after it is the answer.
      const isHeading = used() && !headingTag && (HEADING.test(name) || attrs.role === "heading" || (name === "button" && "aria-expanded" in attrs && attrs.role !== "tab" && !inPageHeader()));
      if (stack.length > MAX_DEPTH) throw new TooDeep();
      // The names of pages in the footer are a menu. A link to a map or a telephone number is a fact.
      const isMenu = foot > 0 && name === "a" && !/^(tel:|mailto:|https?:\/\/[^/]*(google|goo\.gl|maps|osm))/i.test(attrs.href ?? "");
      const isTab = used() && !tab && attrs.role === "tab", isPanel = used() && attrs.role === "tabpanel";
      if (isFoot) { flush(); heading = ""; headingAnchor = undefined; foot++; }
      stack.push({ name, skipped, main: isMain, heading: isHeading, foot: isFoot, menu: isMenu, tab: isTab, panel: isPanel });
      if (isMenu) menu++;
      if (skipped) skip++;
      if (isMain) inMain++;
      if (name === "script" && /ld\+json/i.test(attrs.type ?? "")) jsonLd = "";
      if (name === "title" && !page.title) inTitle = true;
      if (name === "meta" && attrs.name?.toLowerCase() === "description") page.description = attrs.content ?? "";
      if (name === "meta" && attrs.name?.toLowerCase() === "robots" && /noindex/i.test(attrs.content ?? "")) page.noindex = true;
      if (name === "link" && attrs.rel === "canonical") page.canonical = attrs.href;
      if (name === "a" && attrs.href) page.links.push(attrs.href);
      if (!used()) return;
      if (name === "input" && attrs.type?.toLowerCase() === "password") password = true;
      if (attrs.id) anchor = attrs.id;
      if (isTab) tab = { ids: [attrs.id, attrs["aria-controls"]].filter(Boolean), text: "" };
      if (isPanel) {
        const name = tabs.get(attrs["aria-labelledby"] ?? "") ?? tabs.get(attrs.id ?? "") ?? attrs["aria-label"];
        if (name) { flush(); heading = name; headingAnchor = attrs.id; level = 7; }
      }
      if (name === "img" && !headingTag && !tab) {
        const says = pictureText(attrs.alt);
        if (says && /\d/.test(says) && pictures.size < 20 && !pictures.has(says) && !body.includes(says)) { pictures.add(says); append(`\n${says}\n`); }
      }
      if (name === "table" && tables++ === 0) { append("\n"); table = body.length; simple = !headingTag; }
      else if (name === "table") simple = false;
      if (name === "thead") inHead = true;
      if (name === "tr") append(ROW);
      if ((name === "td" || name === "th") && (Number(attrs.colspan) > 1 || Number(attrs.rowspan) > 1)) simple = false;
      if (BLOCK.has(name) || name === "sup" || name === "sub") beside = ""; else if (beside === "closed") beside = "opened";
      if (isHeading) {
        flush();
        heading = "";
        headingTag = name;
        level = /^h[1-6]$/.test(name) ? Number(name[1]) : attrs.role === "heading" ? Number(attrs["aria-level"]) || 2 : 7;
        headingAnchor = attrs.id ?? (anchor || undefined);
      } else if (BLOCK.has(name) && name !== "tr") append("\n");
      if ((name === "strong" || name === "b") && !headingTag) append(BOLD);
      if (headingTag && name === "button" && attrs["aria-expanded"] === "false") folded = true; // also a button inside a heading
      if (name === "td" || name === "th") append(name === "th" || inHead ? HEAD_CELL : CELL);
    },
    ontext(text) {
      if (jsonLd !== null) jsonLd += text;
      if (inTitle) { page.title += text; return; }
      if (!used() || menu) return;
      text = text.replace(MARKS, "");
      if (beside === "opened" && needsRoom(tail, text.slice(0, 40))) text = ` ${text}`;
      beside = "";
      tail = text.slice(-40);
      append(text);
    },
    onclosetag(name) {
      const open = stack.pop();
      if (used() && (name === "strong" || name === "b") && !headingTag) append(BOLD_END);
      if (used() && !BLOCK.has(name) && name !== "img") beside = "closed";
      if (name === "thead") inHead = false;
      if (name === "table" && used() && --tables === 0) {
        if (simple && table >= 0) body = body.slice(0, table) + tableToText(body.slice(table));
        table = -1;
      }
      if (open?.tab && tab) { const name = tidy(tab.text).replace(MARKS, "").replace(/\n/g, " "); if (name) for (const id of tab.ids) tabs.set(id, name); tab = null; }
      if (name === "title") inTitle = false;
      if (name === "script" && jsonLd !== null) { readJsonLd(jsonLd, page); jsonLd = null; }
      if (open?.heading) {
        headingTag = "";
        const title = tidy(heading).replace(/\n/g, " ");
        // An id on the whole page says nothing about where this part is.
        if (!page.faq && FAQ_HEADING.test(title)) page.faq = { heading: title, ...(headingAnchor && !/^(main|content|root|app)$/i.test(headingAnchor) && { anchor: headingAnchor }) };
      }
      else if (used() && BLOCK.has(name) && name !== "tr") append("\n");
      if (open?.panel || open?.foot) { flush(); heading = ""; headingAnchor = undefined; }
      if (open?.foot) foot--;
      if (open?.menu) menu--;
      if (open?.skipped) skip--;
      if (open?.main) inMain--;
    },
  }, { decodeEntities: true });

  function append(text: string) {
    if (tab) tab.text += text;
    else if (headingTag) heading += text;
    else body += text;
  }

  // Real pages nest a few dozen levels. Past the limit, keep what was read so far.
  try { parser.write(html); parser.end(); } catch (e) { if (!(e instanceof TooDeep)) throw e; }
  flush();
  page.sections = withoutTwins(joinSteps(placeUnder(nameBranches(page.sections))));
  page.title = tidy(page.title);
  const answered = new Set(page.sections.map((s) => plain(s.heading)));
  page.unopened = page.unopened.filter((q) => !answered.has(plain(q))); // the answer may be in the data for search engines
  const length = lengthOf(page.sections);
  // A full page can also hold an empty box for a small extra, such as a calculator.
  page.drawn = (EMPTY_APP.test(html) && length < 200) || (length < 40 && /<script\b[^>]*\bsrc=/i.test(html));
  // A shop with a small login box in a corner is still a public page.
  page.login = password && length < 600;
  return page;
}

/** Several branches on one page: each address says whose it is. With only one, the name adds nothing. */
function nameBranches(sections: ParsedSection[]): ParsedSection[] {
  const several = new Set(sections.map((s) => s.place).filter(Boolean)).size > 1;
  return sections.map(({ place, ...s }) => (several && place ? { ...s, heading: `${place}: address and opening hours` } : s));
}

/** Gives every section the heading it belongs to, and drops the headings that have no text of their own. */
function placeUnder(sections: ParsedSection[]): ParsedSection[] {
  const above: { level: number; heading: string; text: string }[] = [];
  for (const s of sections) {
    if (s.data || !s.heading) continue;
    const own = s.level ?? 1;
    while (above.length && above.at(-1)!.level >= own) above.pop();
    // The top heading is nearly always the title of the page, and "FAQ" says nothing about the question below it.
    // A question that can be folded open belongs to a heading only when it follows directly. After "Parking" and its own text comes something new.
    const parent = above.at(-1);
    if (parent && parent.level > 1 && !(own === 7 && parent.text) && !FAQ_HEADING.test(parent.heading) && plain(parent.heading) !== plain(s.heading)) s.under = parent.heading.slice(0, 120);
    above.push({ level: own, heading: s.heading, text: s.text });
  }
  return sections.filter((s) => s.text).map(({ level: _, ...s }) => s);
}

/** "Step 1", "Step 2": one short piece each, but only together do they say how it is done. */
function joinSteps(sections: ParsedSection[]): ParsedSection[] {
  const number = (s: ParsedSection) => Number(s.heading.match(/^(?:step|phase|stage)?\s*0?(\d{1,2})(?:$|[\s.:)–-])/i)?.[1] ?? NaN);
  const out: ParsedSection[] = [];
  for (let i = 0; i < sections.length; i++) {
    let end = i;
    if (number(sections[i]) === 1) while (end + 1 < sections.length && number(sections[end + 1]) === end - i + 2 && sections[end + 1].under === sections[i].under) end++;
    const steps = sections.slice(i, end + 1), text = steps.map((s) => `${s.heading}: ${s.text.replace(/\n/g, " ")}`).join("\n");
    if (steps.length < 2 || text.length > 900) { out.push(sections[i]); continue; }
    out.push({ heading: steps[0].under ?? "", anchor: steps[0].anchor, text });
    i = end;
  }
  return out;
}

/** Many sites publish an FAQ twice: on the page, and as data for search engines. Two copies would look like two different
 *  answers to one question. The data is the cleaner copy, but if the two disagree, what visitors can see is right. */
function withoutTwins(sections: ParsedSection[]): ParsedSection[] {
  const seen = new Map(sections.filter((s) => !s.data).map((s) => [plain(s.heading), s]));
  const drop = new Set<ParsedSection>();
  for (const s of sections) {
    const shown = s.data && s.heading ? seen.get(plain(s.heading)) : undefined;
    if (!shown) continue;
    if (shown.text.startsWith(s.text) && shown.text.length < s.text.length + 80) shown.text = s.text; // only a link such as "Read more" was added
    drop.add(s);
  }
  return sections.filter((s) => !drop.has(s)).map(({ data: _, ...s }) => s);
}

const tidy = (s: string) =>
  s.replace(/[\u200b-\u200d\ufeff\u00ad]/g, "").replace(/[^\S\n]+/g, " ").split("\n").map((l) => l.trim().replace(/^\| /, "")).filter(Boolean).join("\n");

/** Shops publish exact prices and FAQs as structured data for search engines. It is more reliable than page text. */
function readJsonLd(raw: string, page: Page) {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return; }
  const queue: any[] = [data];
  for (let n = 0; queue.length && n < 500; n++) {
    const node = queue.shift();
    if (Array.isArray(node)) { queue.push(...node); continue; }
    if (!node || typeof node !== "object") continue;
    if (node["@graph"]) queue.push(node["@graph"]);
    const type = [node["@type"]].flat();
    if (type.includes("FAQPage")) {
      for (const q of [node.mainEntity].flat()) {
        const answer = q?.acceptedAnswer?.text;
        if (typeof q?.name === "string" && typeof answer === "string") page.sections.push({ heading: tidy(q.name), text: tidy(htmlToText(answer)), data: true });
      }
    }
    if (node.address || node.openingHours || node.openingHoursSpecification) {
      const text = tidy(businessFacts(node));
      if (text) page.sections.push({ heading: "Address and opening hours", text, data: true, ...(typeof node.name === "string" && { place: tidy(node.name).replace(/\n/g, " ") }) });
    }
    if (type.includes("Product") && typeof node.name === "string") {
      const offers = [node.offers].flat().flatMap((o) => (o?.offers ? [o.offers].flat() : [o ?? {}]));
      const offer = offers[0] ?? {};
      // Sizes or colours at different prices: there is no single price to compare.
      const prices = new Set(offers.map((o) => parsePrice(o?.price ?? (o?.lowPrice === o?.highPrice ? o?.lowPrice : null))));
      const price = prices.size === 1 ? [...prices][0] : null;
      const currency = typeof offer.priceCurrency === "string" ? offer.priceCurrency : "";
      const stock = String(offer.availability ?? "").split("/").pop();
      const lines = [price !== null && `Price: ${currency} ${price}`, stock === "InStock" && "In stock", stock === "OutOfStock" && "Out of stock"];
      page.products.push({ name: node.name, price, currency, text: lines.filter(Boolean).join("\n") });
    }
  }
}

export const looksLikeHtml = (s: string) => /<\/?[a-z][^>]*>|&[a-z]+;|&#\d+;/i.test(s);

export function htmlToSections(value: string): Section[] {
  return parsePage(`<body>${value}`).sections;
}
export const htmlToText = (value: string): string =>
  looksLikeHtml(value) ? htmlToSections(value).map((s) => [s.heading, s.text].filter(Boolean).join("\n")).join("\n") : value;
