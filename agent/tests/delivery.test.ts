// The chat file goes to every visitor of every website, so it must travel small and not be sent twice.
import assert from "node:assert/strict";
import { get as ask, type IncomingMessage } from "node:http";
import { test } from "node:test";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { parseConfig } from "../src/config.ts";
import { start } from "../src/server.ts";

const PORT = 4471;
// Not fetch: it unpacks by itself, and then nothing could be seen here.
const load = (path: string, headers: Record<string, string> = {}) => new Promise<{ status: number; headers: IncomingMessage["headers"]; body: Buffer }>((done, reject) => {
  ask({ port: PORT, path, headers }, async (r) => { const parts: Buffer[] = []; for await (const p of r) parts.push(p as Buffer); done({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(parts) }); }).on("error", reject);
});

test("the chat file and the settings are compressed, and an unchanged file is not sent again", async () => {
  const config = parseConfig({ siteName: "T", siteUrl: "http://t.test", contact: { email: "a@t.test" }, sources: [{ type: "json", from: "/nothing.json", title: "{t}", body: ["{b}"], url: "{u}" }], vectors: false, port: PORT }, ".");
  const agent = await start({ ...config, dataDir: ":memory:" }, []);
  try {
    const plain = await load("/widget.js"), br = await load("/widget.js", { "accept-encoding": "gzip, deflate, br" }), gzip = await load("/widget.js", { "accept-encoding": "gzip" });
    assert.equal(plain.headers["content-encoding"], undefined);
    assert.equal(br.headers["content-encoding"], "br");
    assert.ok(brotliDecompressSync(br.body).equals(plain.body) && gunzipSync(gzip.body).equals(plain.body));
    assert.ok(br.body.length < plain.body.length * 0.4, `${br.body.length} of ${plain.body.length} bytes`);
    assert.match(br.headers.vary!, /Accept-Encoding/);
    assert.equal((await load("/widget.js", { "accept-encoding": "gzip;q=0" })).headers["content-encoding"], undefined);
    const again = await load("/widget.js", { "accept-encoding": "br", "if-none-match": br.headers.etag! });
    assert.deepEqual([again.status, again.body.length, again.headers["access-control-allow-origin"]], [304, 0, "*"]);
    assert.equal((await load("/widget.js", { "accept-encoding": "br", "if-none-match": '"old"' })).status, 200);
    const settings = await load("/api/config", { "accept-encoding": "gzip" });
    assert.equal(JSON.parse(gunzipSync(settings.body).toString()).siteName, "T");
  } finally { await agent.close(); }
});
