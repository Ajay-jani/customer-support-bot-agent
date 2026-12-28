// "And how much does it cost?" names no subject: the question before it does. For the two that customers ask most, price and
// time, the subject is looked up here: the product just shown, the same page, or the FAQ about that subject. No AI needed.
import type { Chunk, Doc } from "./documents.ts";
import { GENERAL, sort } from "./faq.ts";
import type { Knowledge } from "./knowledge.ts";
import { plain, tokenize } from "./text.ts";

const IT = "(?:it|this|that|one|they|them|these|those)";
const PRICE = new RegExp(`^(?:how much(?: money)?|how much (?:is|are|for|does|do|will|would) ${IT}(?: cost| be)?|how much (?:does|will|would) ${IT} cost me|(?:what is |whats |what are )?(?:the |its |their )?(?:price|prices|cost|costs|pricing)(?: of ${IT})?|what (?:does|do|will|would) ${IT} cost|(?:iska |uska )?(?:price|kimat|daam) (?:kya|kitna|kitni) (?:hai|he|h)|(?:ye |yeh )?kitn[aei] (?:ka |ki |ke )?(?:hai|he|h))$`);
const TIME = new RegExp(`^how (?:long|soon|fast|much time)(?: (?:does|do|will|would|is) ${IT})?(?: take| be)?$`);

/** What a question without its own subject wants to know, or null when it can stand alone. */
export function asksMore(question: string): "price" | "time" | null {
  const q = plain(question).replace(/^(?:(?:and|also|but|ok|okay|so|then|please|what about|how about|aur) )+/, "");
  return PRICE.test(q) ? "price" : TIME.test(q) ? "time" : null;
}

/** Words of a question that do not say what it is about. */
const EMPTY = new Set(tokenize("build make create develop design do take takes long soon fast cost costs much price need have get offer work want start sell give tell show know time help good"));
/** The words that say what the last question and its page were about. */
export const subjectOf = (last: { question: string; topic?: string }): string[] =>
  [...new Set(tokenize(`${last.question} ${last.topic && !GENERAL.test(last.topic) ? last.topic : ""}`))].filter((w) => !EMPTY.has(w));
const place = (url: string) => url.split("#")[0];

export function followUp(question: string, last: { question: string; from?: { url: string } } | undefined, knowledge: Knowledge): { doc: Doc } | { chunk: Chunk } | null {
  const kind = last && asksMore(question);
  if (!kind) return null;
  const from = last.from && place(last.from.url);
  if (kind === "price" && from) {
    const products = knowledge.docs.filter((d) => typeof d.price === "number" && place(d.url) === from);
    if (products.length === 1) return { doc: products[0] };
  }
  const asked = knowledge.index.chunks.filter((c) => { const h = c.heading || c.title; return h.endsWith("?") && sort(h) === kind && /^(how|what)\b/i.test(h); });
  const words = (c: Chunk) => [...new Set(tokenize(c.heading || c.title))].filter((w) => !EMPTY.has(w));
  const general = (c: Chunk) => GENERAL.test(c.title) || new URL(c.url).pathname === "/";
  // "What does it cost?" on the page about custom AI is about custom AI.
  const here = asked.filter((c) => place(c.url) === from && !general(c)).sort((a, b) => words(a).length - words(b).length)[0];
  if (here) return { chunk: here };
  // "Do you do games?", then the price: the FAQ "How much does a game cost?" A tie between two answers is no answer.
  const subject = new Set(tokenize(last.question).filter((w) => !EMPTY.has(w)));
  const found = asked.filter(general).map((chunk) => { const own = words(chunk), hits = own.filter((w) => subject.has(w)).length; return { chunk, hits, extra: own.length - hits }; })
    .filter((f) => f.hits > 0).sort((a, b) => b.hits - a.hits || a.extra - b.extra);
  const [best, next] = found;
  return best && !(next && next.hits === best.hits && next.extra === best.extra && next.chunk.text !== best.chunk.text) ? { chunk: best.chunk } : null;
}
