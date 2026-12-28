// Small helpers for reading pages as people see them: tables, bold lines used as headings, pictures with words, numbered steps.

/** Marks put into the text while a page is read, and always taken out again. No page can hold them: they are removed from its text first. */
export const ROW = "\u0001", CELL = "\u0002", HEAD_CELL = "\u0003", BOLD = "\u0004", BOLD_END = "\u0005";
export const MARKS = /[\u0001-\u0005]/g;

const oneLine = (s: string) => s.replace(MARKS, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join(", ");

/** A table with a row of names on top: every row then says what its values are, also when it is read alone.
 *  "Pro: 50" cannot be mixed up with another column. Other tables stay as they are, with " | " between the cells. */
export function tableToText(marked: string): string {
  const rows = marked.split(ROW).slice(1).map((row) => {
    const parts = row.split(/([\u0002\u0003])/);
    const cells: { name: boolean; text: string }[] = [];
    for (let i = 1; i < parts.length; i += 2) cells.push({ name: parts[i] === HEAD_CELL, text: oneLine(parts[i + 1]) });
    return cells;
  }).filter((r) => r.some((c) => c.text));
  const [names, ...rest] = rows;
  const named = rest.length > 0 && names.length > 1 && names.slice(1).every((c) => c.name && c.text) && (names[0].name || !names[0].text) && rest.every((r) => r.length <= names.length);
  if (!named) return "\n" + rows.map((r) => r.map((c) => c.text).filter(Boolean).join(" | ")).join("\n") + "\n";
  return "\n" + rest.map((r) => r.map((c, i) => (!c.text ? "" : names[i].text ? `${names[i].text.replace(/:$/, "")}: ${c.text}` : c.text)).filter(Boolean).join(" | ")).join("\n") + "\n";
}

/** Many editors write "<strong>Refunds</strong>" on a line of its own where a heading belongs. One such line can be plain
 *  emphasis, so it takes two. Lines with digits are prices or numbers, which belong to the text beside them. */
export function splitAtBoldLines(text: string): { heading: string; text: string }[] | null {
  const lines = text.split("\n");
  const isName = (l: string, i: number) => l.startsWith(BOLD) && l.endsWith(BOLD_END) && l.lastIndexOf(BOLD) === 0 && l.length >= 5 && l.length <= 82 && !/[\d.,!]/.test(l) && i + 1 < lines.length && !lines[i + 1].startsWith(BOLD);
  if (lines.filter(isName).length < 2) return null;
  const parts = [{ heading: "", text: "" }];
  lines.forEach((l, i) => {
    if (isName(l, i)) parts.push({ heading: l.replace(MARKS, "").trim().replace(/:$/, ""), text: "" });
    else { const p = parts.at(-1)!; p.text += (p.text ? "\n" : "") + l.replace(MARKS, ""); }
  });
  return parts;
}

/** What a picture says, if its description holds a fact ("20% off until 15 November"). Most descriptions only name what is shown. */
export function pictureText(alt: string | undefined): string {
  const text = (alt ?? "").replace(MARKS, "").replace(/\s+/g, " ").trim();
  if (text.length < 12 || text.length > 400 || text.split(" ").length < 3 || /\.(jpe?g|png|webp|svg|gif|avif)$|^(img|dsc|image|photo|picture|screenshot|slide|banner|untitled)[\s_-]*\d/i.test(text)) return "";
  return text;
}

/** Room between two boxes that stand side by side: "18" and "Engineers". Letters of one word that were put into boxes for an
 *  animation stay together, and so do "1" and "st". */
export function needsRoom(before: string, after: string): boolean {
  const a = before.match(/[\p{L}\p{N}]+$/u)?.[0], b = after.match(/^[\p{L}\p{N}]+/u)?.[0];
  if (!a || !b || /^(st|nd|rd|th)$/i.test(b)) return false;
  const digit = (s: string) => /\p{N}/u.test(s);
  return digit(a.at(-1)!) !== digit(b[0]) || (a.length > 1 && b.length > 1 && !digit(a) && !digit(b));
}

/** Address and opening hours that a business publishes for search engines. */
export function businessFacts(node: any): string {
  const place = [node.address].flat()[0], str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
  const address = typeof place === "string" ? place : [place?.streetAddress, place?.addressLocality, place?.addressRegion, place?.postalCode, str(place?.addressCountry?.name ?? place?.addressCountry)].map(str).filter(Boolean).join(", ");
  const day = (d: unknown) => str(d).split("/").pop()!, time = (t: unknown) => str(t).slice(0, 5);
  const hours = [node.openingHoursSpecification].flat().filter((h) => h?.dayOfWeek && !h.validFrom).map((h) => {
    const days = [h.dayOfWeek].flat().map(day).filter(Boolean).join(", ");
    return !days ? "" : !time(h.opens) || time(h.opens) === time(h.closes) ? "" : `${days} ${time(h.opens)} to ${time(h.closes)}`;
  }).filter(Boolean);
  const plain = [node.openingHours].flat().map(str).filter(Boolean);
  return [address && `Address: ${address}`, (hours.length || plain.length) && `Opening hours: ${(hours.length ? hours : plain).join("; ")}`].filter(Boolean).join("\n");
}

/** A line at the bottom of a page that says something: an address, opening times, a number. Not a slogan, not the copyright. */
export const FOOTER_FACT = /\d|\b(open|closed|monday|tuesday|wednesday|thursday|friday|saturday|sunday|road|street|floor)\b/i;
/** An address: a street, or a postal code after a word. */
export const PLACE = /\b(road|street|floor|avenue|lane|marg|nagar)\b|\p{L},? \d{5,6}\b/iu;
export const FOOTER_NOISE = /©|\bcopyright\b|all rights reserved|powered by|\bcookies?\b/i;
