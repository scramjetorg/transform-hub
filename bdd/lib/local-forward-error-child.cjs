const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");
const { createVerserHost } = require("@signicode/verser2-host");
const { forwardRoutedRequest } = require(process.argv[2]);

// Scoped upstream: an actual asynchronous body error is injected after the
// first chunk has crossed Verser's real local response. No Runner is started.
async function main() {
    const host = createVerserHost();
    const body = new PassThrough();
    await host.attachLocalGuest({
        guestId: "bdd-1162", routedDomains: ["bdd-1162.local"],
        listener(req, res) {
            if (req.url === "/independent") {
                res.writeHead(200);
                res.end("alive");
                return;
            }
            void forwardRoutedRequest({
                req, res, path: "/stream", domain: "runner.local",
                transport: {
                    waitForRoute: async () => {},
                    request: async () => ({ statusCode: 200, headers: {}, body }),
                },
            });
        },
    });
    const broker = await host.attachLocalBroker({ brokerId: "bdd-1162-broker" });
    const result = await broker.request({ targetId: "bdd-1162", method: "GET", path: "/stream", headers: {} });
    assert.equal(result.statusCode, 200);
    const terminated = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Original routed response body did not emit error or close after upstream failure")), 5000);
        const finish = event => { clearTimeout(timer); resolve(event); };
        result.body.once("error", () => finish("error"));
        result.body.once("close", () => finish("close"));
    });
    const first = new Promise((resolve, reject) => {
        result.body.once("data", resolve);
        result.body.once("error", reject);
    });
    body.write("started");
    assert.equal(String(await first), "started");
    process.send("started");
    await new Promise(resolve => process.once("message", resolve));
    body.destroy(Object.assign(new Error("upstream reset"), { code: "ECONNRESET" }));
    assert.ok(["error", "close"].includes(await terminated), "Original routed response body must terminate before the independent request");
    const next = await broker.request({ targetId: "bdd-1162", method: "GET", path: "/independent", headers: {} });
    let text = "";
    for await (const chunk of next.body) text += chunk;
    assert.equal(next.statusCode, 200);
    assert.equal(text, "alive");
    process.send("alive");
    await host.close();
    process.disconnect();
}
main().catch(error => { console.error(error); process.exitCode = 1; });
