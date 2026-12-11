import test from "ava";
import { Readable } from "stream";
import { startRustfsTestContainer } from "../../../scripts/test/rustfs-test-container";

// Opt in from packages/manager: SCRAMJET_RUSTFS_INTEGRATION=1 npm run test:ava -- test/object-client-rustfs.spec.ts
const integration = process.env.SCRAMJET_RUSTFS_INTEGRATION === "1" ? test : test.skip;
const partSize = 8 * 1024 * 1024;

async function bytes(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
}

integration("production object client interoperates with RustFS", async t => {
    const fixture = await startRustfsTestContainer("manager-object-client");
    t.teardown(() => fixture.stop());
    const { bucket, client, endpoint, accessKeyId, secretAccessKey } = fixture;
    const factory = require("@aws-lite/client/src/client-factory");
    const admin = await factory(
        { plugins: [require("@aws-lite/s3").default], retries: 0, keepAlive: false, debug: false },
        { accessKeyId, secretAccessKey }, "us-east-1"
    );
    const bucketArgs = { Bucket: bucket, endpoint: `${endpoint}/${bucket}` };

    for (const [key, body] of [
        ["binary/space +?.bin", Buffer.from([0, 255, 128, 10, 0, 42])],
        ["empty", Buffer.alloc(0)],
        ["large-single-put", Buffer.alloc(6 * 1024 * 1024, 0x7b)],
        ["multipart", Buffer.concat([Buffer.alloc(partSize, 0xa5), Buffer.from([0, 1, 255])])]
    ] as Array<[string, Buffer]>) {
        // No size is provided, including for the multipart case.
        const result = await client.putObject(bucket, key, Readable.from([body]), undefined, { purpose: "rustfs-test" });
        t.truthy(result.etag);
        const stat = await client.statObject(bucket, key) as any;
        t.is(stat.ContentLength, body.length);
        t.is(stat.ETag, result.etag);
        t.is(stat.Metadata?.purpose, "rustfs-test");
        t.deepEqual(await bytes(await client.getObject(bucket, key)), body);
        await client.removeObject(bucket, key);
        const missingStat = await t.throwsAsync(() => client.statObject(bucket, key));
        t.is((missingStat as any).code, "NotFound");
        const missingGet = await t.throwsAsync(() => client.getObject(bucket, key));
        t.true(["NoSuchKey", "NotFound"].includes((missingGet as any).code));
    }

    await admin.S3.PutBucketVersioning({ ...bucketArgs, VersioningConfiguration: { Status: "Enabled" } });
    const first = await client.putObject(bucket, "versioned", Buffer.from("first"));
    const second = await client.putObject(bucket, "versioned", Buffer.from("second"));
    t.truthy(first.versionId);
    t.truthy(second.versionId);
    t.not(first.versionId, second.versionId);
    const firstStat = await admin.S3.HeadObject({ ...bucketArgs, Key: "versioned", VersionId: first.versionId });
    const secondStat = await admin.S3.HeadObject({ ...bucketArgs, Key: "versioned", VersionId: second.versionId });
    t.is(firstStat.ETag, first.etag);
    t.is(secondStat.ETag, second.etag);
    t.is((await client.statObject(bucket, "versioned") as any).VersionId, second.versionId);

    const failure = new Error("intentional source failure");
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    async function* failingSource() {
        yield Buffer.alloc(partSize, 0x5a);
        await gate;
        throw failure;
    }
    const upload = client.putObject(bucket, "failed-upload", Readable.from(failingSource()));
    // Attach a rejection handler immediately, even if polling itself fails.
    const outcome = upload.then(() => undefined, error => error);
    let uploadError: unknown;
    try {
        let observed = false;
        for (let attempt = 0; attempt < 100; attempt++) {
            const list = await admin.S3.ListMultipartUploads(bucketArgs);
            if (list.Uploads.some((item: any) => item.Key === "failed-upload")) {
                observed = true;
                break;
            }
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        t.true(observed, "multipart upload must exist before the source fails");
    } finally {
        release();
        uploadError = await outcome;
    }
    t.is(uploadError, failure);
    const remaining = await admin.S3.ListMultipartUploads(bucketArgs);
    t.false(remaining.Uploads.some((item: any) => item.Key === "failed-upload"));
    const missing = await t.throwsAsync(() => client.statObject(bucket, "failed-upload"));
    t.is((missing as any).code, "NotFound");
});
