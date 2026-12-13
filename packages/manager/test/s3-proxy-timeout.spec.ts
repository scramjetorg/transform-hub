import test from "ava";
import { S3Proxy } from "../src/lib/storage-routers/s3-proxy";

test.serial("index writes clear their timeout on success and NoSuchBucket", async t => {
    const originalSetTimeout = global.setTimeout;
    const originalClearTimeout = global.clearTimeout;
    const pending = new Set<ReturnType<typeof setTimeout>>();
    global.setTimeout = ((callback: (...args: any[]) => void, delay?: number, ...args: any[]) => {
        const timer = originalSetTimeout(callback, delay, ...args);
        pending.add(timer);
        return timer;
    }) as typeof setTimeout;
    global.clearTimeout = ((timer: ReturnType<typeof setTimeout>) => {
        pending.delete(timer);
        originalClearTimeout(timer);
    }) as typeof clearTimeout;
    try {
        const signals: AbortSignal[] = [];
        let missing = false;
        const proxy = {
            index: { sequences: [], size: 0, version: "1.0" },
            bucket: "bucket", id: "storage",
            logger: { info() {}, error() {}, warn() {} },
            s3Client: { putObject: async (_bucket: string, _key: string, _body: Buffer, _size: unknown, _metadata: unknown, signal: AbortSignal) => {
                signals.push(signal);
                if (missing) throw { code: "NoSuchBucket" };
            } }
        };
        await S3Proxy.prototype.saveIndex.call(proxy as any);
        t.is(pending.size, 0);
        missing = true;
        await S3Proxy.prototype.saveIndex.call(proxy as any);
        t.is(pending.size, 0);
        t.is(signals.length, 2);
        t.true(signals.every(signal => !signal.aborted));
    } finally {
        for (const timer of pending) originalClearTimeout(timer);
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
    }
});

test.serial("timed-out index write is aborted and retried", async t => {
    const originalSetTimeout = global.setTimeout;
    global.setTimeout = ((callback: (...args: any[]) => void, _delay?: number, ...args: any[]) => originalSetTimeout(callback, 0, ...args)) as typeof setTimeout;
    try {
        const signals: AbortSignal[] = [];
        const proxy = {
            index: { sequences: [], size: 0, version: "1.0" },
            bucket: "bucket", id: "storage",
            logger: { info() {}, error() {}, warn() {} },
            s3Client: { putObject: async (_bucket: string, _key: string, _body: Buffer, _size: unknown, _metadata: unknown, signal: AbortSignal) => {
                signals.push(signal);
                if (signals.length === 1) return new Promise<void>(() => {});
            } }
        };
        await S3Proxy.prototype.saveIndex.call(proxy as any);
        t.is(signals.length, 2);
        t.true(signals[0].aborted);
        t.false(signals[1].aborted);
    } finally {
        global.setTimeout = originalSetTimeout;
    }
});
