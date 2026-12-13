import test from "ava";
import { PassThrough, Readable } from "stream";
import { MultipartApi, uploadMultipart } from "../src/lib/storage-routers/s3-multipart";

const SIZE = 8 * 1024 * 1024;
const result = {} as Awaited<ReturnType<MultipartApi["put"]>>;

function fakeApi() {
    const calls: { name: string; size?: number; part?: number; signal?: AbortSignal }[] = [];
    const bodies: Buffer[] = [];
    const api: MultipartApi = {
        async put(body, signal) { calls.push({ name: "put", size: body.length, signal }); bodies.push(Buffer.from(body)); return result; },
        async create(signal) { calls.push({ name: "create", signal }); return "upload-id"; },
        async part(_id, part, body, signal) { calls.push({ name: "part", part, size: body.length, signal }); bodies.push(Buffer.from(body)); return `etag-${part}`; },
        async complete(_id, parts, signal) { calls.push({ name: "complete", signal }); if (parts.some((p, i) => p.PartNumber !== i + 1 || p.ETag !== `etag-${i + 1}`)) throw new Error("bad parts"); return result; },
        async abort(_id, signal) { calls.push({ name: "abort", signal }); }
    };
    return { api, calls, bodies };
}

test("uploads empty and sub-part data by PUT and multipart boundaries in order", async t => {
    for (const size of [0, SIZE - 1, SIZE, SIZE + 7, SIZE * 2]) {
        const { api, calls, bodies } = fakeApi();
        const bytes = Buffer.alloc(size, 37);
        t.is(await uploadMultipart(Readable.from([bytes]), api), result);
        t.deepEqual(Buffer.concat(bodies), bytes);
        t.deepEqual(calls.map(call => call.name), size < SIZE ? ["put"] : size === SIZE ? ["create", "part", "complete"] : ["create", "part", "part", "complete"]);
        if (size >= SIZE) t.deepEqual(calls.filter(call => call.name === "part").map(call => call.part), size === SIZE ? [1] : [1, 2]);
    }
});

test("does not consume another source chunk while a part is pending", async t => {
    const { api, calls } = fakeApi();
    let release!: () => void;
    let started!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const partStarted = new Promise<void>(resolve => { started = resolve; });
    const part = api.part;
    api.part = async (...args) => { started(); await pending; return part(...args); };
    let reads = 0;
    async function* chunks() { reads++; yield Buffer.alloc(SIZE); reads++; yield Buffer.from("x"); reads++; yield Buffer.from("y"); }
    const uploading = uploadMultipart(Readable.from(chunks(), { highWaterMark: 1 }), api);
    await partStarted;
    // Readable may prefetch one chunk into its own high-water-mark buffer, but not drain it.
    t.true(reads <= 2);
    t.deepEqual(calls.map(call => call.name), ["create"]);
    release();
    await uploading;
    t.deepEqual(calls.map(call => call.name), ["create", "part", "part", "complete"]);
});

test("source failure aborts and settles an active part before cleanup", async t => {
    const { api, calls } = fakeApi();
    const source = new PassThrough();
    const primary = new Error("source failed");
    let started!: () => void;
    const partStarted = new Promise<void>(resolve => { started = resolve; });
    let settled = false;
    api.part = async (_id, _part, _body, signal) => {
        started();
        await new Promise<void>(resolve => signal!.addEventListener("abort", () => setImmediate(resolve), { once: true }));
        settled = true;
        throw new Error("network aborted");
    };
    api.abort = async (_id, signal) => { t.true(settled); t.false(signal!.aborted); calls.push({ name: "abort", signal }); };
    const uploading = uploadMultipart(source, api);
    source.write(Buffer.alloc(SIZE));
    await partStarted;
    source.destroy(primary);
    t.is(await t.throwsAsync(uploading), primary);
    t.deepEqual(calls.map(call => call.name), ["create", "abort"]);
});

test("completion failure preserves the primary error when cleanup fails", async t => {
    const { api, calls } = fakeApi();
    const primary = new Error("completion failed");
    api.complete = async () => { calls.push({ name: "complete" }); throw primary; };
    api.abort = async (_id, signal) => { calls.push({ name: "abort", signal }); throw new Error("NoSuchUpload"); };
    t.is(await t.throwsAsync(uploadMultipart(Readable.from([Buffer.alloc(SIZE)]), api)), primary);
    t.deepEqual(calls.map(call => call.name), ["create", "part", "complete", "abort"]);
    t.false(calls[3].signal!.aborted);
});

test("invalid part acknowledgements cause cleanup", async t => {
    const { api, calls } = fakeApi();
    api.part = async () => "";
    await t.throwsAsync(uploadMultipart(Readable.from([Buffer.alloc(SIZE)]), api), { message: "Invalid multipart part ETag" });
    t.deepEqual(calls.map(call => call.name), ["create", "abort"]);
});

test("caller abort settles the active request before fresh-signal cleanup", async t => {
    const { api, calls } = fakeApi();
    const source = new PassThrough();
    const controller = new AbortController();
    const reason = new Error("caller cancelled");
    let started!: () => void;
    let settled = false;
    const partStarted = new Promise<void>(resolve => { started = resolve; });
    api.part = async (_id, _part, _body, signal) => {
        started();
        await new Promise<void>(resolve => signal!.addEventListener("abort", () => setImmediate(resolve), { once: true }));
        settled = true;
        throw new Error("request cancelled");
    };
    api.abort = async (_id, signal) => { t.true(settled); t.false(signal!.aborted); calls.push({ name: "abort" }); };
    const uploading = uploadMultipart(source, api, controller.signal);
    source.write(Buffer.alloc(SIZE));
    await partStarted;
    controller.abort(reason);
    t.is(await t.throwsAsync(uploading), reason);
    t.deepEqual(calls.map(call => call.name), ["create", "abort"]);
});

test("premature source close aborts the pending part", async t => {
    const { api, calls } = fakeApi();
    const source = new PassThrough();
    let started!: () => void;
    const partStarted = new Promise<void>(resolve => { started = resolve; });
    api.part = async (_id, _part, _body, signal) => {
        started();
        await new Promise<void>(resolve => signal!.addEventListener("abort", () => resolve(), { once: true }));
        throw new Error("request cancelled");
    };
    const uploading = uploadMultipart(source, api);
    source.write(Buffer.alloc(SIZE));
    await partStarted;
    source.destroy();
    await t.throwsAsync(uploading, { message: "Upload source closed before end" });
    t.deepEqual(calls.map(call => call.name), ["create", "abort"]);
});

test("a create acknowledgement received after source failure is still cleaned up", async t => {
    const { api, calls } = fakeApi();
    const source = new PassThrough();
    const primary = new Error("source failed during create");
    let started!: () => void;
    const createStarted = new Promise<void>(resolve => { started = resolve; });
    api.create = async signal => {
        started();
        await new Promise<void>(resolve => signal!.addEventListener("abort", () => resolve(), { once: true }));
        return "upload-id";
    };
    const uploading = uploadMultipart(source, api);
    source.write(Buffer.alloc(SIZE));
    await createStarted;
    source.destroy(primary);
    t.is(await t.throwsAsync(uploading), primary);
    t.deepEqual(calls.map(call => call.name), ["abort"]);
});
