import { After, Given, Then, When } from "@cucumber/cucumber";
import { strict as assert } from "assert";
import { randomUUID } from "crypto";
import { rm } from "fs/promises";
import { Agent, request } from "http";
import net from "net";
import Dockerode from "dockerode";
import { PassThrough, Readable } from "stream";
import { RouteRecorder } from "../../lib/route-recorder";
import { publishedModule } from "../../lib/published-modules";
import { CustomWorld } from "../world";

const { S3Client } = publishedModule<{ S3Client: any }>("@scramjet/host");
const { S3Proxy, createManagerObjectClient } = publishedModule<{ S3Proxy: any; createManagerObjectClient: (config: any) => any }>("@scramjet/manager");
type S3Client = any;

const DEFAULT_RUSTFS_IMAGE = "rustfs/rustfs:1.0.7";
const dockerSmokeImage = "node:22-alpine";
const rustfsAccessKey = "rustfs-test-access-key";
const rustfsSecretKey = "rustfs-test-secret-key";

type ScenarioRustfs = {
    bucket: string;
    client: ReturnType<typeof createManagerObjectClient>;
    sdk: any;
    containerId: string;
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
    stop: () => Promise<void>;
};

async function readStream(stream: Readable): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return Buffer.concat(chunks);
}

function tarHeader(name: string, content: Buffer): Buffer {
    const header = Buffer.alloc(512);
    header.write(name, 0, "ascii");
    header.write("0000644\0", 100, "ascii");
    header.write("0000000\0", 108, "ascii");
    header.write("0000000\0", 116, "ascii");
    header.write(content.length.toString(8).padStart(11, "0") + "\0", 124, "ascii");
    header.write("00000000000\0", 136, "ascii");
    header.write("        ", 148, "ascii");
    header[156] = 0x30;
    header.write("ustar\0", 257, "ascii");
    header.write("00", 263, "ascii");

    let checksum = 0;
    for (const byte of header) checksum += byte;
    header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
    return header;
}

function tarEntry(name: string, content: string): Buffer {
    const body = Buffer.from(content);
    const padded = Buffer.alloc(Math.ceil(body.length / 512) * 512);
    body.copy(padded);
    return Buffer.concat([tarHeader(name, body), padded]);
}

function sequenceArchive(): Buffer {
    return Buffer.concat([
        tarEntry("package.json", JSON.stringify({ name: "rustfs-s3-proxy-sequence", version: "1.0.0", main: "index.js", engines: { node: "*" } })),
        tarEntry("index.js", "module.exports = async () => {};\n"),
        Buffer.alloc(1024)
    ]);
}

async function waitForRustfs(endpoint: string): Promise<void> {
    for (let attempt = 0; attempt < 60; attempt++) {
        const ready = await new Promise<boolean>(resolve => {
            const health = request(`${endpoint}/health/ready`, response => {
                response.resume();
                resolve(response.statusCode === 200);
            });
            health.once("error", () => resolve(false));
            health.setTimeout(1000, () => health.destroy());
            health.end();
        });
        if (ready) return;
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`Scenario-owned RustFS did not become ready at ${endpoint}.`);
}

async function pullImage(docker: Dockerode, image: string): Promise<void> {
    try {
        await docker.getImage(image).inspect();
        return;
    } catch (error: any) {
        if (error?.statusCode !== 404) throw error;
    }

    const stream = await docker.pull(image);
    await new Promise<void>((resolve, reject) => docker.modem.followProgress(stream, error => error ? reject(error) : resolve()));
}

function disposeDockerClient(docker: Dockerode): void {
    // Dockerode can be configured with a persistent HTTP agent. The default
    // Unix-socket client has none, but release one explicitly when present so
    // this daemon scenario never retains a scenario-owned client connection.
    (docker.modem as unknown as { agent?: Agent }).agent?.destroy();
}

async function bddRunnerContainerId(docker: Dockerode): Promise<string | undefined> {
    const owner = process.env.SCRAMJET_BDD_OWNER;
    if (!owner) return undefined;
    const containers = await docker.listContainers({ all: true, filters: { label: [`scramjet.bdd.owner=${owner}`] } });
    return containers.find(container => container.State === "running" && container.Names.some(name => name.includes("bdd-runner-")))?.Id;
}

async function availableLoopbackPort(): Promise<number> {
    const server = net.createServer();
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (!address || typeof address === "string") throw new Error("Could not allocate a loopback port for scenario-owned RustFS.");
    return address.port;
}

async function startScenarioRustfs(world: CustomWorld): Promise<ScenarioRustfs> {
    const docker = new Dockerode();
    const rustfsImage = process.env.SCRAMJET_RUSTFS_TEST_IMAGE || DEFAULT_RUSTFS_IMAGE;
    await pullImage(docker, rustfsImage);
    const runnerId = await bddRunnerContainerId(docker);
    const port = runnerId ? await availableLoopbackPort() : undefined;
    const container = await docker.createContainer({
        Image: rustfsImage,
        Cmd: ["/data"],
        Env: [`RUSTFS_ACCESS_KEY=${rustfsAccessKey}`, `RUSTFS_SECRET_KEY=${rustfsSecretKey}`, "RUSTFS_CONSOLE_ENABLE=false", ...(port ? [`RUSTFS_ADDRESS=0.0.0.0:${port}`] : [])],
        Labels: {
            "org.scramjet.external-services": "rustfs-s3",
            "scramjet.bdd.owner": process.env.SCRAMJET_BDD_OWNER || "external-services-adhoc"
        },
        HostConfig: runnerId
            ? { NetworkMode: `container:${runnerId}`, Tmpfs: { "/data": "rw,uid=10001,gid=10001,mode=1777" } }
            : { PortBindings: { "9000/tcp": [{ HostIp: "127.0.0.1", HostPort: "" }] }, Tmpfs: { "/data": "rw,uid=10001,gid=10001,mode=1777" } }
    });
    let stopped = false;
    const stop = async () => {
        if (stopped) return;
        stopped = true;
        try {
            await container.remove({ force: true });
        } catch (error: any) {
            if (error?.statusCode !== 404) throw error;
        }
    };
    world.scenarioIsolation?.ownContainer(container.id, "external-services RustFS", stop);

    try {
        await container.start();
        const inspected = await container.inspect();
        const binding = inspected.NetworkSettings.Ports?.["9000/tcp"]?.[0];
        if (!port && !binding?.HostPort) throw new Error("Scenario-owned RustFS did not receive a host port binding.");
        const endpoint = port ? `http://127.0.0.1:${port}` : `http://${binding!.HostIp || "127.0.0.1"}:${binding!.HostPort}`;
        try {
            await waitForRustfs(endpoint);
        } catch (error) {
            const logs = await container.logs({ follow: false, stderr: true, stdout: true }).catch(() => Buffer.alloc(0));
            const output = Buffer.isBuffer(logs) ? logs.toString("utf8") : await readStream(logs).then(buffer => buffer.toString("utf8"));
            throw new Error(`${(error as Error).message} Container logs: ${output || "unavailable"}`);
        }
        const client = createManagerObjectClient({
            endPoint: "127.0.0.1",
            port: port || Number(binding!.HostPort),
            useSSL: false,
            accessKey: rustfsAccessKey,
            secretKey: rustfsSecretKey,
            region: "us-east-1"
        });
        const bucket = `sth-external-${randomUUID().replace(/-/g, "")}`;
        const factory = require("@aws-lite/client/src/client-factory");
        const sdk = await factory({ plugins: [require("@aws-lite/s3").default], retries: 0, keepAlive: false, debug: false }, { accessKeyId: rustfsAccessKey, secretAccessKey: rustfsSecretKey }, "us-east-1");
        await sdk.S3.CreateBucket({ Bucket: bucket, endpoint: `${endpoint}/${bucket}` });
        return {
            bucket,
            client,
            sdk,
            containerId: container.id,
            endpoint,
            accessKeyId: rustfsAccessKey,
            secretAccessKey: rustfsSecretKey,
            stop
        };
    } catch (error) {
        await stop().catch(() => undefined);
        throw error;
    }
}

Given("a scenario-owned RustFS S3 service is ready", async function(this: CustomWorld) {
    this.resources.externalRustfs = await startScenarioRustfs(this);
});

When("the production S3Client streams a stored object", async function(this: CustomWorld) {
    const rustfs = this.resources.externalRustfs as ScenarioRustfs;
    const filename = `s3-client-${randomUUID()}.txt`;
    const payload = Buffer.from("external-services production S3Client streaming payload");
    await rustfs.sdk.S3.PutObject({ Bucket: rustfs.bucket, Key: filename, Body: payload, ContentType: "application/octet-stream", endpoint: rustfs.endpoint });
    const client = new S3Client({
        host: rustfs.endpoint,
        region: "us-east-1",
        bucket: rustfs.bucket,
        accessKeyId: rustfs.accessKeyId,
        secretAccessKey: rustfs.secretAccessKey
    });
    this.resources.s3Client = client;
    this.resources.s3Response = await client.getObject({ filename });
    this.resources.s3Payload = payload;
});

Then("the streamed S3 object has its original payload and content type", async function(this: CustomWorld) {
    const response = this.resources.s3Response as { status: number; headers: Record<string, string | string[] | undefined>; data: Readable };
    assert.equal(response.status, 200);
    assert.equal(response.headers["content-type"], "application/octet-stream");
    assert.deepEqual(await readStream(response.data), this.resources.s3Payload);
});

When("the production S3Proxy uploads, retrieves, lists, and deletes a sequence archive", async function(this: CustomWorld) {
    const rustfs = this.resources.externalRustfs as ScenarioRustfs;
    const storageId = `rustfs-${randomUUID()}`;
    const filename = "sequence.tar";
    const archive = sequenceArchive();
    const recorder = new RouteRecorder();
    new S3Proxy(rustfs.client, {
        base: "/api/v1/s3",
        id: storageId,
        bucket: rustfs.bucket,
        bucketLimit: 1024 * 1024,
        router: recorder.asApiRoute()
    });
    this.resources.rustfsStorageId = storageId;

    const upload = recorder.require("downstream", "/api/v1/s3/:filename?", "put").handler as Function;
    const request = Object.assign(new PassThrough(), { params: { filename }, socket: { bytesRead: archive.length } });
    const uploadResultPromise = upload(request);
    request.end(archive);
    const uploadResult = await uploadResultPromise;
    assert.equal(uploadResult.opStatus, "Accepted");
    assert.equal(uploadResult.name, "rustfs-s3-proxy-sequence");

    const list = recorder.require("get", "/api/v1/s3").handler as Function;
    assert.deepEqual(list({}).map((sequence: { _filename: string }) => sequence._filename), [filename]);
    const index = JSON.parse((await readStream(await rustfs.client.getObject(rustfs.bucket, `${storageId}/index.json`))).toString("utf8"));
    assert.equal(index.sequences[0]._filename, filename);

    const download = recorder.require("upstream", "/api/v1/s3/:directory/:filename?").handler as Function;
    assert.deepEqual(await readStream(await download({ params: { filename } }, {})), archive);

    const remove = recorder.require("op", "/api/v1/s3/:filename", "delete").handler as Function;
    assert.deepEqual(await remove({ params: { filename } }), { id: filename, opStatus: "Accepted" });
    assert.deepEqual(list({}), []);
    const updatedIndex = JSON.parse((await readStream(await rustfs.client.getObject(rustfs.bucket, `${storageId}/index.json`))).toString("utf8"));
    assert.deepEqual(updatedIndex.sequences, []);
    await assert.rejects(() => rustfs.client.statObject(rustfs.bucket, `${storageId}/${filename}`));
    this.resources.s3ProxyDeleted = true;
});

Then("the S3 proxy index reflects the deleted stored sequence", function(this: CustomWorld) {
    assert.ok(this.resources.rustfsStorageId, "S3 proxy scenario must use a scenario-owned storage index");
    assert.equal(this.resources.s3ProxyDeleted, true);
});

When("I create, start, inspect, stop, read logs, and remove a scenario-labeled Docker container", async function(this: CustomWorld) {
    const docker = new Dockerode();
    this.resources.dockerClient = docker;
    await pullImage(docker, dockerSmokeImage);
    const label = `docker-daemon-${randomUUID()}`;
    const container = await docker.createContainer({
        Image: dockerSmokeImage,
        Cmd: ["sh", "-c", "printf docker-daemon-smoke; sleep 30"],
        Labels: {
            "org.scramjet.docker-daemon": label,
            "scramjet.bdd.owner": process.env.SCRAMJET_BDD_OWNER || "external-services-adhoc"
        }
    });
    this.scenarioIsolation?.ownContainer(container.id, "docker-daemon smoke", async () => {
        try {
            await container.remove({ force: true });
        } catch (error: any) {
            if (error?.statusCode !== 404) throw error;
        }
    });
    await container.start();
    const running = await container.inspect();
    assert.equal(running.State.Running, true);
    assert.equal(running.Config.Labels?.["org.scramjet.docker-daemon"], label);
    await container.stop({ t: 1 });
    assert.equal((await container.inspect()).State.Running, false);
    const logs = await container.logs({ follow: false, stderr: true, stdout: true });
    const logOutput = Buffer.isBuffer(logs) ? logs : await readStream(logs);
    assert.match(logOutput.toString("utf8"), /docker-daemon-smoke/);
    await this.scenarioLifecycle.stop(container.id);
    this.resources.dockerLifecycleComplete = true;
});

Then("the Docker daemon container lifecycle completed cleanly", function(this: CustomWorld) {
    assert.equal(this.resources.dockerLifecycleComplete, true);
});

After({ tags: "@docker-daemon" }, function(this: CustomWorld) {
    const docker = this.resources.dockerClient as Dockerode | undefined;
    if (docker) disposeDockerClient(docker);
    this.resources.dockerClient = undefined;
});

After({ tags: "@rustfs-s3" }, async function(this: CustomWorld) {
    (this.resources.s3Client as S3Client | undefined)?.dispose();
    const storageId = this.resources.rustfsStorageId as string | undefined;
    if (storageId) await rm(`/tmp/manager/${storageId}`, { recursive: true, force: true });
    const rustfs = this.resources.externalRustfs as ScenarioRustfs | undefined;
    if (rustfs) {
        await rustfs.stop();
        await this.scenarioLifecycle.stop(rustfs.containerId);
    }
});
