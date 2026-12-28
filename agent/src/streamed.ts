// React and Next.js can send a page with "Loading..." in it first, and the real text at the very end, with small script
// calls that say where each part belongs. A browser puts the parts in place; this does the same, so the text is read where visitors see it.

/** More than any real page has. It keeps a hostile page from costing much time. */
const MAX_PARTS = 1000, MAX_DEPTH = 100;

export function inPlace(html: string): string {
  if (!html.includes("$RC(") && !html.includes("$RR(")) return html;
  // $RC and $RR: (place, part). $RS: (part, place). The place is an empty <template> with that id.
  const partFor = new Map<string, string>();
  for (const [, call, a, b] of html.matchAll(/\$R([CRS])\("([^"\\]+)","([^"\\]+)"/g)) {
    if (partFor.size >= MAX_PARTS) break;
    if (call === "S") partFor.set(b, a); else partFor.set(a, b);
  }

  // Take the parts out of the end of the page.
  const wanted = new Set(partFor.values()), parts = new Map<string, string>();
  const opening = /<div hidden id="([^"]+)">/g;
  let rest = "", from = 0;
  for (let m; (m = opening.exec(html)); ) {
    if (!wanted.has(m[1]) || parts.has(m[1])) continue;
    const end = closing(html, opening.lastIndex, /<(\/?)div(?=[\s>/])[^>]*>/gi);
    if (!end) break; // React closes every part. Looking to the end of a broken page again and again would only cost time.
    parts.set(m[1], html.slice(opening.lastIndex, end.start));
    rest += html.slice(from, m.index);
    from = opening.lastIndex = end.end;
  }
  rest += html.slice(from);

  let broken = false;
  const fill = (text: string, depth: number): string => {
    const place = /<template id="([^"]+)"><\/template>/g;
    let out = "", at = 0;
    for (let m; (m = place.exec(text)); ) {
      const id = partFor.get(m[1]), part = id === undefined ? undefined : parts.get(id);
      if (part === undefined || depth > MAX_DEPTH) continue;
      parts.delete(id!); // each part has one place, so nothing can go round in circles
      out += text.slice(at, m.index) + fill(part, depth + 1);
      at = place.lastIndex;
      // The loading text stands between the place and the comment that ends this block.
      if (!broken && text.slice(Math.max(0, m.index - 9), m.index) === "<!--$?-->") {
        const end = closing(text, at, /<!--(\/?)\$[?!~]?-->/g);
        if (end) at = end.start; else broken = true;
      }
      place.lastIndex = at;
    }
    return out + text.slice(at);
  };
  const page = fill(rest, 0);
  // A part whose place was not found stays at the end, where it was.
  return page + [...parts].map(([id, part]) => `<div hidden id="${id}">${part}</div>`).join("");
}

/** Where the block that is open at `from` ends. `marks` finds its opening and closing marks; group 1 is "/" for a closing one. */
function closing(text: string, from: number, marks: RegExp): { start: number; end: number } | null {
  marks.lastIndex = from;
  for (let depth = 1, m; (m = marks.exec(text)); ) {
    depth += m[1] ? -1 : 1;
    if (!depth) return { start: m.index, end: marks.lastIndex };
  }
  return null;
}
