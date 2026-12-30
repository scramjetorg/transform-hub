import test from "ava";
import { Host } from "../src/lib/host";

function configured(config: Record<string, any>, explicit = false): boolean {
    const host = Object.create(Host.prototype) as any;
    host.config = {
        cpmId: "", cpmUrl: "", platform: {},
        verser2: { enabled: true, hostUrl: "https://127.0.0.1:2443" },
        ...config
    };
    host.startupOptions = { verser2HostUrlExplicit: explicit };
    return !!host.isCPMConfigured();
}

test("native managed activation requires identity, explicit HTTPS endpoint and enabled transport", t => {
    t.false(configured({ cpmId: "manager" }));
    t.true(configured({ cpmId: "manager" }, true));
    t.true(configured({ platform: { space: "org:manager" } }, true));
    t.false(configured({}, true));
    t.false(configured({ cpmId: "manager", verser2: { enabled: false, hostUrl: "https://manager" } }, true));
    t.false(configured({ cpmId: "manager", verser2: { enabled: true, hostUrl: "http://manager" } }, true));
    t.false(configured({ cpmId: "manager", verser2: { enabled: true, hostUrl: "invalid" } }, true));
});

test("legacy managed and URL-only standalone configurations retain their behavior", t => {
    t.true(configured({ cpmId: "manager", cpmUrl: "http://legacy" }));
    t.true(configured({ platform: { api: "http://platform", space: "org:manager" } }));
    t.false(configured({ cpmUrl: "http://legacy" }));
    t.false(configured({ platform: { api: "http://platform" } }));
});

test("native storage is not exposed until the broker agent is installed", t => {
    const host = Object.create(Host.prototype) as any;
    host.config = { cpmId: "manager", cpmUrl: "", platform: {}, verser2: { enabled: true, hostUrl: "https://manager" } };
    host.startupOptions = { verser2HostUrlExplicit: true };
    host.logger = {};
    const client = { logger: { pipe: () => {} }, setAgent: () => { t.is(host.s3Client, undefined); } };
    t.throws(() => host.attachS3Client(client), { message: "Native Manager storage requires a broker agent" });
    t.is(host.s3Client, undefined);
    host.cpmConnector = { getHttpAgent: () => ({}) };
    host.attachS3Client(client);
    t.is(host.s3Client, client);
});
