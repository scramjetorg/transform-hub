import { execFile, spawnSync } from "child_process";
import { request } from "http";
import { createManagerObjectClient, ManagerObjectClient } from "../../packages/manager/src/lib/storage-routers/object-client";

const DEFAULT_RUSTFS_IMAGE = "rustfs/rustfs:1.0.7";
const accessKeyId = "rustfs-test-access-key";
const secretAccessKey = "rustfs-test-secret-key";

type DockerResult = {
    stdout: string;
    stderr: string;
};

export type RustfsTestContainer = {
    bucket: string;
    client: ManagerObjectClient;
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
    stop: () => Promise<void>;
};

function errorCode(error: unknown): string | undefined {
    if (typeof error !== "object" || error === null || !("code" in error)) return undefined;

    const { code } = error as { code?: unknown };
    return typeof code === "string" ? code : undefined;
}

function dockerUnavailable(output: string): boolean {
    return /Cannot connect to the Docker daemon|permission denied while trying to connect/i.test(output);
}

/** Returns a skip reason only when Docker itself cannot be used. */
export function rustfsDockerSkipReason(): string | undefined {
    const result = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], { encoding: "utf8" });
    const output = `${result.stdout || ""}${result.stderr || ""}`;

    if (result.error && errorCode(result.error) === "ENOENT") return "Docker CLI is unavailable";
    if (result.status !== 0 && dockerUnavailable(output)) return "Docker daemon is unavailable";
    if (result.status !== 0) throw new Error(`Docker preflight failed: ${output.trim()}`);

    return undefined;
}

function runDocker(args: string[]): Promise<DockerResult> {
    return new Promise((resolve, reject) => {
        execFile("docker", args, { encoding: "utf8" }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error(`docker ${args.join(" ")} failed: ${String(stderr).trim() || error.message}`));
                return;
            }

            resolve({ stdout: String(stdout), stderr: String(stderr) });
        });
    });
}

function pause(milliseconds: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function isReady(endpoint: string): Promise<boolean> {
    return new Promise(resolve => {
        const healthRequest = request(`${endpoint}/health/ready`, response => {
            response.resume();
            resolve(response.statusCode === 200);
        });

        healthRequest.once("error", () => resolve(false));
        healthRequest.setTimeout(1000, () => healthRequest.destroy());
        healthRequest.end();
    });
}

async function waitForReady(endpoint: string): Promise<void> {
    for (let attempt = 0; attempt < 60; attempt++) {
        if (await isReady(endpoint)) return;
        await pause(250);
    }

    throw new Error(`RustFS did not become ready at ${endpoint}`);
}

export async function startRustfsTestContainer(scope: string): Promise<RustfsTestContainer> {
    const run = await runDocker([
        "run", "--detach", "--rm",
        "--label", `org.scramjet.rustfs-test=${scope}`,
        "--env", `RUSTFS_ACCESS_KEY=${accessKeyId}`,
        "--env", `RUSTFS_SECRET_KEY=${secretAccessKey}`,
        "--env", "RUSTFS_CONSOLE_ENABLE=false",
        "--tmpfs", "/data:rw,uid=10001,gid=10001,mode=1777",
        "--publish", "127.0.0.1::9000",
        process.env.SCRAMJET_RUSTFS_TEST_IMAGE || DEFAULT_RUSTFS_IMAGE,
        "/data"
    ]);
    const containerId = run.stdout.trim();

    try {
        const portResult = await runDocker(["port", containerId, "9000/tcp"]);
        const portMatch = portResult.stdout.match(/:(\d+)\s*$/);

        const port = portMatch?.[1];

        if (!port) throw new Error(`Could not determine RustFS port: ${portResult.stdout.trim()}`);

        const endpoint = `http://127.0.0.1:${port}`;
        await waitForReady(endpoint);

        const bucket = `sth-rustfs-${process.pid}-${Date.now()}`;
        const factory = require("@aws-lite/client/src/client-factory");
        const sdk = await factory({ plugins: [require("@aws-lite/s3").default], retries: 0, keepAlive: false, debug: false }, { accessKeyId, secretAccessKey }, "us-east-1");
        await sdk.S3.CreateBucket({ Bucket: bucket, endpoint: `${endpoint}/${bucket}` });
        const client = createManagerObjectClient({
            endPoint: "127.0.0.1",
            port: Number(port),
            useSSL: false,
            accessKey: accessKeyId,
            secretKey: secretAccessKey,
            region: "us-east-1"
        });

        return {
            bucket,
            client,
            endpoint,
            accessKeyId,
            secretAccessKey,
            stop: async () => {
                try {
                    await runDocker(["rm", "--force", containerId]);
                } catch (error) {
                    if (!/No such container/i.test(String(error))) throw error;
                }
            }
        };
    } catch (error) {
        await runDocker(["rm", "--force", containerId]).catch(() => undefined);
        throw error;
    }
}
