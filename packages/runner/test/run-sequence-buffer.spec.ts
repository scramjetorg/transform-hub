import test from "ava";
import { PassThrough } from "stream";
import { BufferStream, DataStream, StringStream } from "scramjet";
import { loadScramjetEntries } from "../../model/src/scramjet-entries";
import { Runner } from "../src/runner";

test("legacy runner preserves intermediate BufferStream identity and bytes", async t => {
    const outputStream = new PassThrough();
    const chunks: Buffer[] = [];
    outputStream.on("data", chunk => chunks.push(chunk));
    const ended = new Promise<void>(resolve => outputStream.once("end", resolve));
    const fake = {
        inputDataStream: new DataStream(),
        outputDataStream: new DataStream(),
        hostClient: { outputStream, monitorStream: new PassThrough() },
        logger: { debug() {}, info() {}, error() {} },
        context: {},
        sendPang() {},
    };
    const payload = Buffer.from([0, 0xff, 0xc3, 0x28]);
    const intermediate = BufferStream.from([payload]);
    let seen: unknown;

    await Runner.prototype.runSequence.call(fake as unknown as Runner<any>, [
        () => intermediate,
        (input: unknown) => { seen = input; return input; },
    ]);
    await ended;
    t.is(seen, intermediate);
    t.deepEqual(Buffer.concat(chunks), payload);
});

test("legacy runner handles ESM stream kinds without wrapping or corrupting output", async t => {
    const [, esm] = await loadScramjetEntries();
    if (!esm) throw new Error("Expected the ESM Scramjet entrypoint");
    t.not(esm.BufferStream, BufferStream);
    t.not(esm.DataStream, DataStream);
    t.not(esm.StringStream, StringStream);

    for (const kind of ["buffer", "string", "data", "ndjson"] as const) {
        const outputStream = new PassThrough();
        const raw: Buffer[] = [];
        const serialized: unknown[] = [];
        outputStream.on("data", chunk => raw.push(chunk));
        const outputDataStream = new DataStream();
        outputDataStream.on("data", chunk => serialized.push(chunk));
        const fake = {
            inputDataStream: new DataStream(), outputDataStream,
            hostClient: { outputStream, monitorStream: new PassThrough() },
            logger: { debug() {}, info() {}, error() {} }, context: {}, sendPang() {},
        };
        const payload = Buffer.from([0, 0xff, 0xc3, 0x28]);
        const stream = kind === "buffer" ? esm.BufferStream.from([payload]) :
            kind === "string" ? esm.StringStream.from(["raw text"]) :
                kind === "ndjson" ? esm.StringStream.from(["json"]) : esm.DataStream.from([{ value: 42 }]);
        if (kind === "ndjson") Object.assign(stream, { contentType: "application/x-ndjson" });
        let seen: unknown;
        await Runner.prototype.runSequence.call(fake as unknown as Runner<any>, [
            () => stream, (input: unknown) => { seen = input; return input; },
        ]);
        t.is(seen, stream, kind);
        if (kind === "buffer" || kind === "string") t.deepEqual(serialized, []);
        else t.deepEqual(raw, []);
        if (kind === "buffer") t.deepEqual(Buffer.concat(raw), payload);
        if (kind === "string") t.is(Buffer.concat(raw).toString(), "raw text");
        if (kind === "data") t.deepEqual(serialized, [{ value: 42 }]);
        if (kind === "ndjson") t.deepEqual(serialized, ["json"]);
    }
});
