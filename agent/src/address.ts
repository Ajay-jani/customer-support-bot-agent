// "What is your address?" shares no word with "1305, Wings Business Bay, 150 Feet Ring Rd". So the address is recognised by
// its form, under a heading where a site gives its own, and quoted as written. Free, and no AI can change a number in it.
import type { Chunk } from "./documents.ts";
import type { SearchIndex } from "./search.ts";
import { plain } from "./text.ts";

const PLACE = "(?:office|shop|store|showroom|studio|clinic|company|head ?office|headquarters|business)";
const KIND = "(?:(?:full|exact|complete|postal|street|office|shop|store|showroom|studio|clinic|company|business|physical) )*";
/** Only when this is the whole question. "Where is your office in Pune?" and "change my address" ask something else. */
const ASKS = [
  `^(?:what(?: i)?s |what is |give me |send me |share |tell me |show me |can i (?:get|have) |i need |i want )?(?:your |ur |the |our )?${KIND}address(?: of (?:your|ur|the) ${PLACE})?$`,
  `^where (?:is|s) (?:your|ur|the) ${PLACE}(?: located| based| situated)?$`,
  "^where (?:are|r) (?:you|u|you guys)(?: located| based| situated)?$",
  `^(?:aap ?k[aie] |your |ur )?(?:${PLACE} (?:ka |ki )?)?(?:address|pata) (?:kya|kaha|kahan) (?:hai|he|h)$`,
  `^(?:aap ?k[aie] |your |ur )?${PLACE} (?:kaha|kahan)(?: par| pe)? (?:hai|he|h)$`,
].map((p) => new RegExp(p));

export function asksForAddress(question: string, siteName: string): boolean {
  const q = ` ${plain(question)} `.replace(` ${plain(`${siteName}'s`)} `, " your ").replace(` address of ${plain(siteName)} `, " your address ").replace(` where is ${plain(siteName)} `, " where are you ")
    .trim().replace(/^(?:(?:hi|hello|hey|please|pls|plz|and|so|ok) )+/, "").replace(/ (?:please|pls|plz)$/, "");
  return ASKS.some((r) => r.test(q));
}

const HEADING = /\b(address|office|offices|headquarters|location|locations|located|find us|visit us|visit|contact|get in touch|reach us|showroom|where (are|is))\b/i;
const STREET = "(?:road|rd|street|st|avenue|ave|lane|ln|floor|building|plaza|square|highway|marg|nagar|chowk|circle|complex|tower|towers|park|drive|way|quay|strasse|rue)";
const POSTCODE = /\b(\d{6}|\d{3} \d{3}|\d{5}(?:-\d{4})?|[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2})\b/;
/** "14 Harbour Street": a number with a street close behind it. */
const NUMBERED = new RegExp(`\\d[\\w/-]*,? (?:[\\p{L}'.]+,? ){0,4}${STREET}\\b`, "iu");

/** The site's own addresses: one passage for each different place, the clearest first. */
export function addresses(index: SearchIndex): { chunk: Chunk; text: string }[] {
  const found = index.chunks.flatMap((chunk) => {
    const heading = chunk.heading || chunk.title;
    if (!HEADING.test(heading) && !/\b(contact|find us|visit us|locations?)\b/i.test(chunk.title)) return [];
    const line = chunk.text.split("\n").find((l) => NUMBERED.test(l) && l.length <= 420);
    if (!line) return [];
    // A page that is all about the address comes before a legal page that also mentions it.
    const rank = /\b(address|office|headquarters|located|location|where)\b/i.test(heading) ? 0 : /\bcontact\b/i.test(chunk.title) ? 1 : 2;
    return [{ chunk, text: line.trim(), rank, place: line.match(POSTCODE)?.[1].replace(/\W/g, "") ?? plain(line.match(NUMBERED)![0]) }];
  }).sort((a, b) => a.rank - b.rank || a.text.length - b.text.length);
  return found.filter((f, i) => found.findIndex((o) => o.place === f.place) === i);
}
