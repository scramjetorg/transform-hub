import test from "ava";
import { PassThrough } from "stream";
import { mapToInputDataStream, readInputStreamHeaders } from "../src/input-stream";

test("input headers preserve body bytes and text decodes split UTF-8", async t => {
    const input = new PassThrough();
    const headers = readInputStreamHeaders(input);
    input.write(Buffer.concat([Buffer.from("Content-Type: text/plain\r\nX-Name: café\r\n\r\n"), Buffer.from([0xe2])]));
    t.deepEqual(await headers, { "content-type": "text/plain", "x-name": "café" });
    const text = mapToInputDataStream(input, "text/plain");
    const chunks: string[] = [];
    text.on("data", chunk => chunks.push(chunk));
    const ended = new Promise<void>((resolve, reject) => text.once("end", resolve).once("error", reject));
    input.write(Buffer.from([0x82]));
    input.end(Buffer.from([0xac]));
    await ended;
    t.is(chunks.join(""), "€");
});

test("input headers preserve arbitrary binary body bytes", async t => {
    const input = new PassThrough();
    const headers = readInputStreamHeaders(input);
    const payload = Buffer.from([0xff, 0, 0xc3]);
    input.write(Buffer.concat([Buffer.from("Content-Type: application/octet-stream\r\n\r\n"), payload]));
    await headers;
    const stream = mapToInputDataStream(input, "application/octet-stream");
    const chunks: Buffer[] = [];
    stream.on("data", chunk => chunks.push(chunk));
    const ended = new Promise<void>((resolve, reject) => stream.once("end", resolve).once("error", reject));
    input.end();
    await ended;
    t.deepEqual(Buffer.concat(chunks), payload);
});
