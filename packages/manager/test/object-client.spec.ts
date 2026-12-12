import test from "ava";
import { createServer } from "http";
import { AddressInfo } from "net";
import { once } from "events";
import { createManagerObjectClient } from "../src/lib/storage-routers/object-client";

test("object client uses path-style requests and normalizes results and errors", async t => {
    const requests: string[] = [];
    const server = createServer((request, response) => {
        requests.push(`${request.method} ${request.url}`);
        request.resume();
        if (request.method === "HEAD") {
            response.writeHead(404).end();
        } else if (request.method === "GET") {
            response.writeHead(404, { "content-type": "application/xml" });
            response.end("<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>");
        } else if (request.method === "PUT") {
            response.writeHead(200, { etag: '"abc"', "x-amz-version-id": "v1" }).end();
        } else response.writeHead(204).end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.teardown(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    const client = createManagerObjectClient({ endPoint: "127.0.0.1", port: (server.address() as AddressInfo).port, useSSL: false, region: "us-east-1", accessKey: "access", secretKey: "secret" });
    const key = "dir/hello world+?.txt";
    const statError = await t.throwsAsync(() => client.statObject("bucket", key));
    t.is((statError as any).code, "NotFound");
    const getError = await t.throwsAsync(() => client.getObject("bucket", key));
    t.is((getError as any).code, "NoSuchKey");
    t.deepEqual(await client.putObject("bucket", key, Buffer.from("hello")), { etag: "abc", versionId: "v1" });
    await client.removeObject("bucket", key);
    t.deepEqual(requests, ["HEAD", "GET", "PUT", "DELETE"].map(method => `${method} /bucket/dir/hello%20world%2B%3F.txt`));
});

test("missing explicit credentials are rejected", t => {
    t.throws(() => createManagerObjectClient({ endPoint: "localhost" }), { message: /explicit credentials/ });
});

test("unsafe key segments are rejected before any network request", async t => {
    let requests = 0;
    const server = createServer((_request, response) => { requests++; response.writeHead(500).end(); });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.teardown(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    const client = createManagerObjectClient({ endPoint: "127.0.0.1", port: (server.address() as AddressInfo).port, useSSL: false, accessKey: "access", secretKey: "secret" });
    for (const key of ["", "/a", "a/", "a//b", ".", "..", "a/./b", "a/../b"]) {
        for (const operation of [
            () => client.statObject("bucket", key),
            () => client.getObject("bucket", key),
            () => client.putObject("bucket", key, Buffer.from("data")),
            () => client.removeObject("bucket", key)
        ]) {
            await t.throwsAsync(operation, { message: /Object key must not contain/ });
        }
    }
    t.is(requests, 0);
});

test("ordinary PUT does not retry a retryable failure", async t => {
    let requests = 0;
    const server = createServer((request, response) => {
        requests++;
        request.resume();
        request.on("end", () => response.writeHead(503, { "content-type": "application/xml" }).end("<Error><Code>SlowDown</Code><Message>retry later</Message></Error>"));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.teardown(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    const client = createManagerObjectClient({ endPoint: "127.0.0.1", port: (server.address() as AddressInfo).port, useSSL: false, region: "us-east-1", accessKey: "access", secretKey: "secret" });
    const error = await t.throwsAsync(() => client.putObject("bucket", "object", Buffer.from("data")));
    t.is((error as any).statusCode, 503);
    t.is(requests, 1);
});

test("multipart upload returns the complete operation acknowledgement", async t => {
    const calls: string[] = [];
    const server = createServer((request, response) => {
        calls.push(`${request.method} ${request.url}`);
        request.resume();
        request.on("end", () => {
            if (request.method === "POST" && request.url?.includes("?uploads")) {
                response.writeHead(200, { "content-type": "application/xml" }).end("<InitiateMultipartUploadResult><UploadId>upload1</UploadId></InitiateMultipartUploadResult>");
            } else if (request.method === "PUT") {
                response.writeHead(200, { etag: '"part"' }).end();
            } else {
                response.writeHead(200, { "content-type": "application/xml", "x-amz-version-id": "v2" }).end('<CompleteMultipartUploadResult><ETag>"final"</ETag></CompleteMultipartUploadResult>');
            }
        });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.teardown(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    const client = createManagerObjectClient({ endPoint: "127.0.0.1", port: (server.address() as AddressInfo).port, useSSL: false, region: "us-east-1", accessKey: "access", secretKey: "secret" });
    t.deepEqual(await client.putObject("bucket", "object", Buffer.alloc(8 * 1024 * 1024)), { etag: "final", versionId: "v2" });
    t.is(calls.length, 3);
    t.true(calls[0].startsWith("POST /bucket/object?uploads"));
    t.true(calls[1].startsWith("PUT /bucket/object?"));
    t.true(calls[2].startsWith("POST /bucket/object?"));
});

test("destroying a streaming GET cancels its underlying response", async t => {
    let closed!: () => void;
    const closedPromise = new Promise<void>(resolve => { closed = resolve; });
    const server = createServer((_request, response) => {
        response.on("close", closed);
        response.writeHead(200, { "content-type": "application/octet-stream" });
        response.write("first");
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.teardown(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    const client = createManagerObjectClient({ endPoint: "127.0.0.1", port: (server.address() as AddressInfo).port, useSSL: false, region: "us-east-1", accessKey: "access", secretKey: "secret" });
    const body = await client.getObject("bucket", "object");
    body.destroy();
    await closedPromise;
    t.pass();
});

test("bucket region is discovered once and used to sign subsequent requests", async t => {
    const calls: { url?: string; authorization?: string }[] = [];
    const server = createServer((request, response) => {
        calls.push({ url: request.url, authorization: request.headers.authorization });
        if (request.url?.includes("?location")) {
            response.writeHead(200, { "content-type": "application/xml" }).end('<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">eu-west-1</LocationConstraint>');
        } else response.writeHead(200).end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.teardown(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    const client = createManagerObjectClient({ endPoint: "127.0.0.1", port: (server.address() as AddressInfo).port, useSSL: false, accessKey: "access", secretKey: "secret" });
    await client.statObject("bucket", "one");
    await client.statObject("bucket", "two");
    t.is(calls.length, 3);
    t.regex(calls[0].authorization!, /\/us-east-1\/s3\//);
    t.regex(calls[1].authorization!, /\/eu-west-1\/s3\//);
    t.regex(calls[2].authorization!, /\/eu-west-1\/s3\//);
});
