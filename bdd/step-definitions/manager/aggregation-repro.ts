/**
 * BDD step definitions for MANAGER-002 Manager aggregation regression.
 *
 * Covers 0rail/transform-hub#15: MultiManager-proxied Manager endpoints
 * /list, /all_sequences, /instances include inventory from connected hubs.
 *
 * Lifecycle:
 *   @aggregation-repro-cleanup scenarios tear down the MM+Manager+hubs stack.
 *
 * Environment variables:
 *   SCRAMJET_SPAWN_TS=1        – run from TypeScript source via tsx
 *   SCRAMJET_TEST_LOG=1         – pipe child process stdout/stderr
 *   AGGREGATION_REPRO_BASE_PORT – optional fixed MM port (defaults to a free port)
 */

import { Given, When, Then, Before, After } from "@cucumber/cucumber";
import { strict as assert } from "assert";
import { ChildProcess, spawn } from "child_process";
import { X509Certificate } from "crypto";
import { PassThrough } from "stream";
import { resolve } from "path";
import { createVerserBroker, type VerserBroker } from "@signicode/verser2-guest-node";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { request as httpRequest } from "http";
import { request as httpsRequest } from "https";
import { promisify } from "util";
import { CustomWorld } from "../world";
import { ClientUtils } from "@scramjet/client-utils";
import { HostClient } from "@scramjet/api-client";
import { MultiManagerClient } from "@scramjet/multi-manager-api-client";
import { disposeClient } from "./common";
import { isSuccessfulReadinessResponse, isTransientReadinessStatus } from "../../lib/readiness-contract";
import { resolvePublishedBin } from "../../lib/published-artifacts";
import { publishedSourceEntry } from "../../lib/published-modules";
const { createManagerLifecycleLog, safeEndpointOutcome, readinessTimeoutError } = require("../../lib/manager-lifecycle-log.js");
const { getOwnership, ensureOwnershipPaths } = require("../../lib/ownership.js");

const freeport = promisify(require("freeport"));
const ownership = getOwnership(process.env);
ensureOwnershipPaths(ownership);

const FIXTURE_ROOT = "bdd/fixtures/manager-aggregation";

Before({ tags: "@aggregation-repro-cleanup" }, function(this: CustomWorld, scenario: any) {
    this.resources.managerLifecycleScenario = scenario?.pickle?.name || "unknown scenario";
});

function aggregationProcesses(world: CustomWorld): ChildProcess[] {
    if (!world.resources.aggProcesses) {
        world.resources.aggProcesses = [];
    }

    return world.resources.aggProcesses;
}

function managerLifecycleLog(world: CustomWorld): any {
    if (!world.resources.managerLifecycleLog) world.resources.managerLifecycleLog = createManagerLifecycleLog({ world });
    return world.resources.managerLifecycleLog;
}

function managerProcesses(world: CustomWorld): Array<{ role: string; name: string; child?: ChildProcess }> {
    const processes: Array<{ role: string; name: string; child?: ChildProcess }> = [];
    if (world.resources.aggMMProcess) processes.push({ role: "MultiManager", name: "aggregation MultiManager", child: world.resources.aggMMProcess });
    const hubs = world.resources.aggHubs as Record<string, { process?: ChildProcess }> | undefined;
    for (const [name, hub] of Object.entries(hubs || {})) {
        if (hub.process) processes.push({ role: "Hub", name, child: hub.process });
    }
    return processes;
}

function observedHubStates(world: CustomWorld, hubs: any[]): Array<{ id: string; name: string; pid?: number; active: boolean }> {
    const ownedHubs = world.resources.aggHubs as Record<string, { process?: ChildProcess; id?: string }> | undefined;
    return hubs.map(hub => {
        const id = String(hub.id || "unknown");
        const owner = Object.entries(ownedHubs || {}).find(([name, value]) => name === id || value.id === id);
        return { id, name: owner?.[0] || id, pid: owner?.[1].process?.pid, active: hub.isConnectionActive === true };
    });
}

async function waitForGetFailure(baseUrl: string, endpoint: string, timeoutMs = 10_000): Promise<void> {
    const client = new ClientUtils(baseUrl);
    const deadline = Date.now() + timeoutMs;
    let responded = false;
    let lastError: Error | undefined;

    try {
        while (Date.now() < deadline) {
            try {
                await client.get(endpoint);
                responded = true;
            } catch (error) {
                lastError = error as Error;
                return;
            }

            await sleep(50);
        }

        throw readinessTimeoutError(endpoint, lastError, responded);
    } finally {
        client.dispose();
    }
}

After({ tags: "@aggregation-repro-cleanup" }, async function (this: CustomWorld) {
    const errors: Error[] = [];

    const admissionBroker = this.resources.aggAdmissionBroker as VerserBroker | undefined;
    if (admissionBroker) {
        try {
            await admissionBroker.close("aggregation TLS admission scenario cleanup");
        } catch (error) {
            errors.push(error instanceof Error ? error : new Error(String(error)));
        }
        delete this.resources.aggAdmissionBroker;
    }

    // Stop owned aggregation processes concurrently with safe error aggregation.
    const results = await Promise.allSettled(
        aggregationProcesses(this).map(proc => this.scenarioLifecycle.stop(proc))
    );
    for (const result of results) {
        if (result.status === "rejected") {
            errors.push(result.reason instanceof Error ? result.reason : new Error(String(result.reason)));
        }
    }

    if (this.resources.aggMMProcess) {
        try {
            await this.scenarioLifecycle.stop(this.resources.aggMMProcess);
        } catch (error) {
            errors.push(error instanceof Error ? error : new Error(String(error)));
        }
        delete this.resources.aggMMProcess;
    }

    const hubs = this.resources.aggHubs as Record<string, { client?: HostClient }> | undefined;
    for (const hub of Object.values(hubs || {})) disposeClient(hub.client);
    disposeClient(this.resources.aggManagerClient);
    disposeClient(this.resources.aggMMClient);

    if (this.resources.aggTempDir) {
        rmSync(this.resources.aggTempDir, { recursive: true, force: true });
        delete this.resources.aggTempDir;
    }

    delete this.resources.aggProcesses;
    delete this.resources.aggHubs;
    this.resources.aggReproCleanup = true;

    if (errors.length > 0) {
        const aggregate = new Error(
            `Aggregation repro cleanup: ${errors.length} process(es) failed to stop: ${errors.map(e => e.message).join("; ")}`
        );

        (aggregate as any).cleanupErrors = errors;
        throw aggregate;
    }
});

/**
 * Get the executable command for a package (source or built).
 */
function getExecutableCmd(packageName: string): string[] {
    if (process.env.SCRAMJET_SPAWN_TS) {
        if (process.env.SCRAMJET_RELEASE_PRERELEASE_BDD_RECORD) resolvePublishedBin(`@scramjet/${packageName}`, packageName);
        return ["npx", "tsx", publishedSourceEntry(`@scramjet/${packageName}`, "bin", "start.ts")];
    }
    return [resolvePublishedBin(`@scramjet/${packageName}`, packageName)];
}

function getRepoRoot(): string {
    const cwd = process.cwd();

    return existsSync(resolve(cwd, "packages")) ? cwd : resolve(cwd, "..");
}

/**
 * Spawn a process and resolve when it's ready.
 */
function spawnProcess(
    cmd: string[],
    options: string[],
    readyMatch?: string,
    timeout = 15000,
    env: Record<string, string | undefined> = {},
    lifecycle?: CustomWorld["scenarioLifecycle"]
): Promise<ChildProcess> {
    return new Promise((resolve, reject) => {
        const fullCmd = [...cmd, ...options];
        const childEnv: NodeJS.ProcessEnv = {
            ...process.env,
            SCRAMJET_BDD_RUN_ID: ownership.runId,
            SCRAMJET_BDD_CHUNK_ID: ownership.chunkId,
            SCRAMJET_BDD_OWNER: ownership.owner,
        };
        for (const [key, value] of Object.entries(env)) {
            if (value === undefined) delete childEnv[key];
            else childEnv[key] = value;
        }
        const proc = spawn("/usr/bin/env", fullCmd, {
            detached: true,
            env: childEnv,
            stdio: ["ignore", "pipe", "pipe"]
        });
        lifecycle?.ownChild(proc, `aggregation:${cmd[cmd.length - 1]}`, { group: true });

        const diagnosticProcess = proc as ChildProcess & { __bddStdoutTail?: string; __bddStderrTail?: string };
        diagnosticProcess.__bddStdoutTail = "";
        diagnosticProcess.__bddStderrTail = "";
        const appendTail = (key: "__bddStdoutTail" | "__bddStderrTail", data: Buffer) => {
            diagnosticProcess[key] = `${diagnosticProcess[key] || ""}${data.toString()}`.slice(-8_192);
        };
        proc.stdout?.on("data", data => appendTail("__bddStdoutTail", Buffer.from(data)));
        proc.stderr?.on("data", data => appendTail("__bddStderrTail", Buffer.from(data)));

        const timer = setTimeout(() => {
            void (async () => {
                let teardownError: any;
                try {
                    if (lifecycle) await lifecycle.stop(proc);
                } catch (error) {
                    teardownError = error;
                }
                const timeoutError: any = new Error(`Timeout waiting for process to be ready (${readyMatch || "no pattern"})`);
                if (teardownError) {
                    timeoutError.cleanupErrors = [teardownError];
                    timeoutError.cause = teardownError;
                    timeoutError.message += `; teardown failed: ${teardownError.message}`;
                }
                reject(timeoutError);
            })();
        }, timeout);

        proc.stderr?.on("data", (data: Buffer) => {
            if (!process.env.SCRAMJET_TEST_LOG) {
                return;
            }

            process.stderr.write(data);
        });

        if (readyMatch) {
            proc.stdout?.on("data", (data: Buffer) => {
                const text = data.toString();

                if (process.env.SCRAMJET_TEST_LOG) {
                    process.stdout.write(data);
                }

                if (text.includes(readyMatch)) {
                    clearTimeout(timer);
                    resolve(proc);
                }
            });
        } else {
            // The caller owns the observable API readiness check. Do not add
            // an unobservable startup sleep here.
            clearTimeout(timer);
            resolve(proc);
        }

        if (!readyMatch && process.env.SCRAMJET_TEST_LOG) {
            proc.stdout?.on("data", (data: Buffer) => process.stdout.write(data));
        }

        proc.on("error", (err) => {
            clearTimeout(timer);
            reject(err);
        });
    });
}

function processDiagnostics(proc: ChildProcess): string {
    const diagnosticProcess = proc as ChildProcess & { __bddStdoutTail?: string; __bddStderrTail?: string };
    return `exitCode=${proc.exitCode ?? "running"}; stdoutTail=${JSON.stringify(diagnosticProcess.__bddStdoutTail || "")}; ` +
        `stderrTail=${JSON.stringify(diagnosticProcess.__bddStderrTail || "")}`;
}

async function waitForRequiredHubInstances(
    apiBase: string,
    requiredNames: string[],
    proc: ChildProcess,
    managerApiBase?: string,
    managerId?: string,
    lifecycle?: any,
    timeoutMs = 20_000,
    skipRpcProbe = false,
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastStatus: number | undefined;
    let lastBody = "";
    let lastError: Error | undefined;

    while (Date.now() < deadline) {
        if (proc.exitCode !== null) {
            throw new Error(`Hub exited before required instances became ready; ${processDiagnostics(proc)}`);
        }
        try {
            const response = await rawHttpRequest("GET", `${apiBase}/instances`, undefined, {});
            lastStatus = response.status;
            lastBody = await response.text();
            if (response.status === 200) {
                const payload = JSON.parse(lastBody);
                const instances = Array.isArray(payload) ? payload : payload?.instances;
                const names = new Set((Array.isArray(instances) ? instances : []).map((item: any) => item.instanceName || item.id));
                if (requiredNames.every(name => names.has(name))) {
                    for (const name of requiredNames) {
                        if (skipRpcProbe) continue;
                        const probe = await rawHttpRequest(
                            "GET",
                            `${apiBase}/instance/${encodeURIComponent(name)}/rpc/test/abc`,
                            undefined,
                            {},
                        );
                        const probeBody = await probe.text();
                        if (probe.status !== 200 || probeBody !== "GET /abc") {
                            const error = new Error(`Local RPC readiness for ${name} returned ${probe.status}/${JSON.stringify(probeBody)}`) as Error & { status?: number };
                            error.status = probe.status;
                            throw error;
                        }
                    }
                    return;
                }
            } else if (response.status !== 404 && response.status !== 503) {
                throw new Error(`Hub instance readiness returned permanent HTTP ${response.status}: ${lastBody}`);
            }
        } catch (error) {
            lastError = error as Error;
            if (!isExpectedReadinessError(error)) throw error;
        }
        await sleep(50);
    }

    let managerInstances = "unavailable";
    if (managerApiBase && managerId) {
        try {
            const response = await rawHttpRequest("GET", `${managerApiBase}/cpm/${managerId}/api/v1/instances`, undefined, {});
            managerInstances = `${response.status}/${JSON.stringify(await response.text())}`;
        } catch (error) {
            managerInstances = `error=${(error as Error).message}`;
        }
    }
    const unexpected = lifecycle?.unexpectedExitRecords?.() || [];
    throw new Error(
        `Timed out waiting for exact Hub instances ${JSON.stringify(requiredNames)}; ` +
        `last status=${lastStatus ?? "none"}; body=${JSON.stringify(lastBody)}; ` +
        `error=${lastError?.message || "none"}; managerInstances=${managerInstances}; ` +
        `unexpectedExitRecords=${JSON.stringify(unexpected)}; ${processDiagnostics(proc)}`
    );
}

/**
 * Sleep helper.
 */
function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function waitUntilStreamContainsBounded(
    stream: NodeJS.ReadableStream,
    expected: string,
    timeout = 20_000,
    maxBuffered = 8_192
): Promise<boolean> {
    const maxWindow = Math.max(maxBuffered, expected.length * 2);
    let recent = "";

    return new Promise((resolve, reject) => {
        const cleanup = () => {
            clearTimeout(timer);
            stream.off("data", onData);
            stream.off("end", onEnd);
            stream.off("error", onError);
        };
        const finish = (result: boolean) => {
            cleanup();
            resolve(result);
        };
        const fail = (error: Error) => {
            cleanup();
            reject(error);
        };
        const onData = (chunk: Buffer | string) => {
            recent += chunk.toString();
            if (recent.length > maxWindow) {
                recent = recent.slice(-maxWindow);
            }

            if (recent.includes(expected)) {
                finish(true);
            }
        };
        const onEnd = () => fail(new Error("End of stream reached"));
        const onError = (error: Error) => fail(error);
        const timer = setTimeout(() => {
            fail(new Error(`Stream did not contain ${JSON.stringify(expected)} before timeout`));
        }, timeout);

        stream.on("data", onData);
        stream.on("end", onEnd);
        stream.on("error", onError);
    });
}

async function waitForGet(baseUrl: string, endpoint: string, timeoutMs = 20_000): Promise<void> {
    const client = new ClientUtils(baseUrl);
    const deadline = Date.now() + timeoutMs;
    let lastError: Error | undefined;

    try {
        while (Date.now() < deadline) {
            try {
                await client.get(endpoint);
                return;
            } catch (error) {
                lastError = error as Error;
                if (!isExpectedReadinessError(error)) throw error;
                await sleep(50);
            }
        }

        throw readinessTimeoutError(endpoint, lastError);
    } finally {
        client.dispose();
    }
}

function isExpectedReadinessError(error: unknown): boolean {
    const candidate = error as any;
    const status = Number(candidate?.status ?? candidate?.response?.status);
    if (status === 404 || status === 503) return true;

    const code = String(candidate?.code || candidate?.cause?.code || candidate?.reason?.code || "");
    const message = String(candidate?.message || candidate?.reason?.message || "");
    return ["CANNOT_CONNECT", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE"].includes(code) ||
        /ECONNREFUSED|ECONNRESET|ETIMEDOUT|socket hang up|fetch failed/i.test(message);
}

async function waitForManagerTopicActor(
    world: CustomWorld,
    topicName: string,
    hubName: string,
    role: "provider" | "consumer",
    timeoutMs = 15_000
): Promise<void> {
    const client = new ClientUtils((world.resources.aggMMClient as MultiManagerClient).apiBase);
    const managerId = world.resources.aggManagerId as string;
    const deadline = Date.now() + timeoutMs;
    let lastTopics: unknown;

    try {
        while (Date.now() < deadline) {
            lastTopics = await client.get<any>(`cpm/${managerId}/api/v1/topics`);

            const topics = Array.isArray(lastTopics) ? lastTopics : [];
            const topic = topics.find((item: any) => item.name === topicName || item.topicName === topicName);
            const actors = Array.isArray(topic?.actors) ? topic.actors : [];
            const matchingActor = actors.find((actor: any) =>
                actor.hostId === hubName &&
                actor.type === "host" &&
                actor.role === role &&
                actor.retired !== true
            );

            if (matchingActor) {
                return;
            }

            await sleep(50);
        }

        assert.fail(
            `Expected Manager topic ${topicName} to include ${role} actor for ${hubName}, ` +
            `last topics: ${JSON.stringify(lastTopics)}`
        );
    } finally {
        client.dispose();
    }
}

async function rawHttpRequest(method: string, url: string, body: string | undefined, headers: Record<string, string>) {
    return new Promise<{ status: number; text: () => Promise<string> }>((resolve, reject) => {
        const target = new URL(url);
        const request = (target.protocol === "https:" ? httpsRequest : httpRequest)({
            method,
            protocol: target.protocol,
            hostname: target.hostname,
            port: target.port,
            path: `${target.pathname}${target.search}`,
            headers
        }, (response) => {
            const chunks: Buffer[] = [];

            response.on("data", chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
            response.on("error", reject);
            response.on("end", () => {
                const text = Buffer.concat(chunks).toString("utf8");

                resolve({
                    status: response.statusCode || 0,
                    text: async () => text
                });
            });
        });

        request.on("error", reject);
        if (body !== undefined) {
            request.write(body);
        }
        request.end();
    });
}

async function queryManagerProxy(world: CustomWorld, endpoint: string): Promise<void> {
    const mmClient = world.resources.aggMMClient as MultiManagerClient;
    const managerId = world.resources.aggManagerId as string;
    const clientUtils = new ClientUtils(mmClient.apiBase);

    try {
        const response = await clientUtils.get<any>(
            `cpm/${managerId}/api/v1${endpoint}`
        );

        world.resources.aggProxyResponse = response;
        world.resources.aggProxyError = null;
        world.resources.aggProxyEndpoint = endpoint;
    } catch (e) {
        world.resources.aggProxyResponse = null;
        world.resources.aggProxyError = e;
        world.resources.aggProxyEndpoint = endpoint;
    } finally {
        clientUtils.dispose();
    }
}

function aggregationManagerProxyUrl(world: CustomWorld, endpoint: string): string {
    const mmClient = world.resources.aggMMClient as MultiManagerClient;
    const managerId = world.resources.aggManagerId as string;
    const normalizedEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;

    return `${mmClient.apiBase}/cpm/${managerId}/api/v1${normalizedEndpoint}`;
}

function aggregationRootUrl(world: CustomWorld, endpoint: string): string {
    const mmClient = world.resources.aggMMClient as MultiManagerClient;
    const managerId = world.resources.aggManagerId as string;
    const rootBase = mmClient.apiBase.replace(/\/api\/v1\/?$/, "");
    const resolvedEndpoint = endpoint.replace("mgr-PLACEHOLDER", managerId);
    const normalizedEndpoint = resolvedEndpoint.startsWith("/") ? resolvedEndpoint : `/${resolvedEndpoint}`;

    return `${rootBase}${normalizedEndpoint}`;
}

function aggregationHubUrl(world: CustomWorld, hubName: string, endpoint: string): string {
    const hubs = world.resources.aggHubs as Record<string, { apiBase: string }> || {};
    const hub = hubs[hubName];

    assert.ok(hub, `Hub ${hubName} not found`);

    const rootBase = hub.apiBase.replace(/\/api\/v1\/?$/, "");
    const normalizedEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;

    return `${rootBase}${normalizedEndpoint}`;
}

function aggregationHub(world: CustomWorld, hubName: string): { client: HostClient } {
    const hubs = world.resources.aggHubs as Record<string, { client: HostClient }> || {};
    const hub = hubs[hubName];

    assert.ok(hub, `Hub ${hubName} not found`);

    return hub;
}

async function sendAggregationManagerProxyRequest(
    world: CustomWorld,
    method: string,
    endpoint: string,
    body: string,
    headersJson: string
): Promise<void> {
    world.response = await rawHttpRequest(
        method,
        aggregationManagerProxyUrl(world, endpoint),
        body,
        JSON.parse(headersJson) as Record<string, string>
    );
}

// =========================================================================
// Background steps
// =========================================================================

Given("native managed Hub registration uses scenario mutual TLS", async function(this: CustomWorld) {
    assert.ok(this.scenarioIsolation);
    const tls = await this.scenarioIsolation.createMtlsControlIngress();
    this.resources.aggNativeManagedHub = true;
    this.resources.aggVerser2UseLocalhost = true;
    this.resources.aggVerser2AdmissionCaFile = tls.allowedClient.caFile;
    this.resources.aggVerser2CA = readFileSync(tls.allowedClient.caFile, "utf8");
    this.resources.aggNativeClientTls = tls.allowedClient;
    this.resources.aggVerser2HubClientTls = { "hub-rpc": tls.allowedClient };
    this.resources.aggVerser2AllowedClientFingerprints = [tls.allowedFingerprint];
    this.resources.aggVerser2MultiManagerTls = {
        caFile: tls.allowedClient.caFile,
        ...tls.server.tls,
    };
});

Given("the aggregation MultiManager requires mutual TLS with scenario certificates", async function(this: CustomWorld) {
    assert.ok(this.scenarioIsolation, "ScenarioIsolation must be installed before creating the MultiManager mTLS identity");
    const tls = await this.scenarioIsolation.createMtlsControlIngress();
    const secondFingerprint = new X509Certificate(readFileSync(tls.rejectedClient.certFile)).fingerprint256;
    assert.notEqual(tls.allowedFingerprint, secondFingerprint, "The two Hub mTLS identities must have distinct fingerprints");

    this.resources.aggVerser2UseLocalhost = true;
    this.resources.aggVerser2AdmissionCaFile = tls.allowedClient.caFile;
    this.resources.aggVerser2MultiManagerTls = {
        caFile: tls.allowedClient.caFile,
        certFile: tls.server.tls.certFile,
        keyFile: tls.server.tls.keyFile,
        clientAuthCaFile: tls.server.tls.clientAuthCaFile,
        mtlsRequired: true,
    };
    this.resources.aggVerser2AllowedClientFingerprints = [tls.allowedFingerprint, secondFingerprint];
    this.resources.aggVerser2HubClientTls = {
        "hub-1": tls.allowedClient,
        "hub-2": tls.rejectedClient,
    };
    this.resources.aggSequenceRpcPayload = `cross-hub-mtls-${Date.now()}-${Math.random().toString(16).slice(2)}`;
});

Given("the aggregation MultiManager uses server-authenticated TLS with scenario certificates", function(this: CustomWorld) {
    assert.ok(this.scenarioIsolation, "ScenarioIsolation must be installed before creating the MultiManager TLS identity");
    const tls = this.scenarioIsolation.createVerser2TlsCredentials();

    this.resources.aggVerser2UseLocalhost = true;
    this.resources.aggVerser2AdmissionCaFile = tls.caFile;
    this.resources.aggVerser2MultiManagerTls = {
        caFile: tls.caFile,
        certFile: tls.certFile,
        keyFile: tls.keyFile,
        mtlsRequired: false,
    };
    this.resources.aggVerser2AllowedClientFingerprints = [];
    this.resources.aggVerser2HubClientTls = {};
    this.resources.aggSequenceRpcPayload = `cross-hub-one-way-tls-${Date.now()}-${Math.random().toString(16).slice(2)}`;
});

Given(/^scenario TLS private keys are owner-only files under \/tmp$/, function(this: CustomWorld) {
    const isolation = this.scenarioIsolation;
    assert.ok(isolation, "ScenarioIsolation must exist before checking TLS private-key storage");
    const certificatesDir = resolve(isolation.certificatesDir);
    const privateKeys = isolation.privateCredentialPaths();
    assert.ok(certificatesDir.startsWith("/tmp/"), `Scenario TLS directory must be under /tmp, got ${certificatesDir}`);
    assert.equal(statSync(certificatesDir).mode & 0o777, 0o700, "Scenario TLS directory must be owner-only");
    assert.ok(privateKeys.length > 0, "Expected generated scenario-private TLS keys");
    for (const keyFile of privateKeys) {
        assert.ok(keyFile.startsWith(`${certificatesDir}/`), `Private key escaped scenario TLS directory: ${keyFile}`);
        assert.equal(statSync(keyFile).mode & 0o777, 0o600, `Private key must be owner-only: ${keyFile}`);
    }
});

Given("an isolated MultiManager aggregation stack", { timeout: 30000 }, async function (this: CustomWorld) {
    const runId = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const mmPort = process.env.AGGREGATION_REPRO_BASE_PORT
        ? parseInt(process.env.AGGREGATION_REPRO_BASE_PORT, 10)
        : await freeport();
    const verser2Port = await freeport();
    const verser2PublicUrl = this.resources.aggVerser2UseLocalhost === true
        ? `https://localhost:${verser2Port}`
        : `https://127.0.0.1:${verser2Port}`;
    const id = `mm-agg-${runId}`;
    const managerId = `mgr-agg-${runId}`;
    const tempDir = mkdtempSync(resolve(ownership.tempPath, "manager-aggregation-"));

    const mmOptions = [
        `--id=${id}`,
        `--server-api-port=${mmPort}`,
        `--host=${this.resources.aggNativeManagedHub ? "127.0.0.1" : "0.0.0.0"}`,
        `--verser2-host-bind-port=${verser2Port}`,
        "--verser2-host-bind-host=0.0.0.0",
        `--verser2-host-public-url=${verser2PublicUrl}`,
        "--verser2-allow-local-peers=true",
        `--verser2-host-identity-dir=${tempDir}/verser2-mm`,
        "--log-level=INFO",
    ];

    const cmd = getExecutableCmd("multi-manager");
    const mmEnv = {
        SCRAMJET_VERSER2_HOST_BIND_PORT: String(verser2Port),
        SCRAMJET_VERSER2_HOST_BIND_HOST: "0.0.0.0",
        SCRAMJET_VERSER2_HOST_PUBLIC_URL: verser2PublicUrl,
        SCRAMJET_VERSER2_ALLOW_LOCAL_PEERS: "true",
        SCRAMJET_VERSER2_HOST_IDENTITY_DIR: `${tempDir}/verser2-mm`
    };
    const tlsConfig = this.resources.aggVerser2MultiManagerTls as Record<string, unknown> | undefined;
    if (tlsConfig) {
        const configPath = resolve(tempDir, "verser2-host-config.json");
        writeFileSync(configPath, JSON.stringify({
            ...(this.resources.aggNativeManagedHub ? { manager: {
                id: managerId,
                verser2: {
                    localBroker: { peerId: `manager.${managerId}.broker`, routeDomain: `manager.${managerId}.scramjet.internal` },
                    localGuest: { peerId: `manager.${managerId}.guest`, routeDomain: `manager.${managerId}.scramjet.internal` },
                },
            } } : {}),
            verser2: {
                host: {
                    publicUrl: verser2PublicUrl,
                    tls: tlsConfig,
                },
                registration: {
                    allowedClientFingerprints: this.resources.aggVerser2AllowedClientFingerprints || [],
                },
            },
        }, null, 2));
        mmOptions.push(`--config=${configPath}`);
    }
    const proc = await spawnProcess(cmd, mmOptions, undefined, 15_000, {
        ...mmEnv
    }, this.scenarioLifecycle);

    this.resources.aggMMProcess = proc;
    this.resources.aggMMCommand = cmd;
    this.resources.aggMMOptions = mmOptions;
    this.resources.aggMMEnv = mmEnv;
    this.resources.aggMMId = id;
    this.resources.aggMMApiBase = `http://127.0.0.1:${mmPort}/api/v1`;
    this.resources.aggMMClient = new MultiManagerClient(this.resources.aggMMApiBase);
    this.resources.aggManagerId = managerId;
    this.resources.aggTempDir = tempDir;
    this.resources.aggVerser2Port = verser2Port;
    this.resources.aggVerser2PublicUrl = verser2PublicUrl;

    // The native scenario provisions the embedded Manager and trust at startup;
    // it must not use legacy HTTP to configure or wait for the control plane.
    if (this.resources.aggNativeManagedHub) return;

    const diagnostics = managerLifecycleLog(this);
    try {
        await waitForGet(this.resources.aggMMApiBase, "version", 20_000);
        diagnostics.apiReady(managerId, proc.pid);
    } catch (error) {
        diagnostics.failure({ managerId, operation: "wait for initial MultiManager API readiness", endpoint: (error as any)?.managerEndpointName || "version", unmetCondition: "MultiManager API did not become ready", endpointOutcome: { error }, processes: managerProcesses(this), lifecycle: this.scenarioLifecycle });
        throw error;
    }

    const mmClient = this.resources.aggMMClient as MultiManagerClient;
    const managerConfig = {
        id: managerId,
        verser2: {
            localBroker: {
                peerId: `manager.${managerId}.broker`,
                routeDomain: `manager.${managerId}.scramjet.internal`,
            },
            localGuest: {
                peerId: `manager.${managerId}.guest`,
                routeDomain: `manager.${managerId}.scramjet.internal`,
            },
        },
    };

    let response: any;
    try {
        response = await mmClient.startManager(managerConfig as any);
        assert.ok(response, "Expected Manager to be started");
        diagnostics.managerStarted(managerId, proc.pid);
    } catch (error) {
        diagnostics.failure({ managerId, operation: "start initial Manager", endpoint: "Manager start", unmetCondition: "MultiManager did not accept Manager start", endpointOutcome: { error }, processes: managerProcesses(this), lifecycle: this.scenarioLifecycle });
        throw error;
    }

    // Fetch verser2 trust material
    const client = new ClientUtils(this.resources.aggMMApiBase);
    let trustMaterial: any;

    try {
        trustMaterial = await client.get<any>(`verser2/trust/${managerId}`);
    } catch (e) {
        // Manager might not expose trust endpoint yet; the scenario will fail later if trust is required.
        console.log("Note: could not fetch verser2 trust material:", (e as Error).message);
    } finally {
        client.dispose();
    }

    this.resources.aggManagerConfig = managerConfig;
    this.resources.aggManagerClient = response;
    if (trustMaterial?.ca) {
        this.resources.aggVerser2CA = trustMaterial.ca;
    }
});

Given("an STH hub {string} is connected to the aggregation Manager", {
    timeout: 60000
}, async function (
    this: CustomWorld,
    hubName: string
) {
    const apiPort = await freeport();
    const instancesPort = await freeport();
    const runnerHostPort = await freeport();
    const controlIngressPort = await freeport();
    const tempDir = this.resources.aggTempDir as string;
    const runHubName = `${hubName}-${this.resources.aggManagerId}`;
    const managerId = this.resources.aggManagerId as string;
    const verser2Port = this.resources.aggVerser2Port as number;
    const hubDir = resolve(tempDir, runHubName);
    const configPath = `${hubDir}/sth-config.json`;

    rmSync(hubDir, { recursive: true, force: true });
    mkdirSync(hubDir, { recursive: true });

    const cwd = getRepoRoot();
    const sequencesRootAbsolute = resolve(cwd, `${FIXTURE_ROOT}/sequences`);
    let startupConfigAbsolute = resolve(cwd, `${FIXTURE_ROOT}/startup/${hubName}.json`);
    if (this.resources.aggColdRpcObserverPort) {
        const startup = JSON.parse(readFileSync(startupConfigAbsolute, "utf8"));
        const target = (startup.sequences || []).find((sequence: any) => sequence.instanceName === "hub-rpc-api-main");
        assert.ok(target, "Cold RPC fixture startup did not define the required Node instance");
        target.appConfig = { ...(target.appConfig || {}), rpcObserverPort: this.resources.aggColdRpcObserverPort };
        startupConfigAbsolute = resolve(hubDir, "cold-rpc-startup.json");
        writeFileSync(startupConfigAbsolute, JSON.stringify(startup, null, 2));
    }
    writeFileSync(configPath, JSON.stringify({
        verser2: {
            controlIngress: {
                host: {
                    bindHost: "127.0.0.1",
                    bindPort: controlIngressPort,
                    publicUrl: `https://127.0.0.1:${controlIngressPort}`,
                },
            },
            runnerHost: {
                enabled: true,
                identityDir: `${hubDir}/verser2-runner-host`,
                host: {
                    bindHost: "127.0.0.1",
                    bindPort: runnerHostPort,
                    publicUrl: `https://127.0.0.1:${runnerHostPort}`,
                },
                localBroker: {
                    peerId: `sth.${runHubName}.runner.broker`,
                },
            },
        },
    }, null, 2));

    const cmd = process.env.SCRAMJET_SPAWN_TS
        ? ["npx", "tsx", publishedSourceEntry("@scramjet/sth", "bin", "hub.ts")]
        : [resolvePublishedBin("@scramjet/sth", "scramjet-transform-hub")];

    const hubOpts = [
        `--id=${hubName}`,
        `--config=${configPath}`,
        ...(this.resources.aggNativeManagedHub ? [] : [`--cpm-url=${this.resources.aggMMApiBase}`]),
        `--cpm-id=${managerId}`,
        `--port=${apiPort}`,
        `--hostname=127.0.0.1`,
        `--instances-server-port=${instancesPort}`,
        `--runtime-adapter=process`,
        `--sequences-root=${sequencesRootAbsolute}`,
        `--startup-config=${startupConfigAbsolute}`,
        `--identify-existing`,
        "--log-level=INFO",
        "--kill-on-exit",
        // verser2: connect to Manager
        `--verser2-enabled=true`,
        `--verser2-host-url=${this.resources.aggVerser2PublicUrl || `https://127.0.0.1:${verser2Port}`}`,
        `--verser2-guest-peer-id=sth.${runHubName}.guest`,
        `--verser2-guest-route-domain=sth.${runHubName}.scramjet.internal`,
        `--verser2-broker-peer-id=sth.${runHubName}.broker`,
        `--verser2-broker-target-domain=manager.${managerId}.scramjet.internal`,
    ];

    const hubEnv: Record<string, string | undefined> = {
        SCRAMJET_VERSER2_RUNNER_HOST_BIND_PORT: String(runnerHostPort),
        SCRAMJET_VERSER2_HOST_URL: String(this.resources.aggVerser2PublicUrl || `https://127.0.0.1:${verser2Port}`),
        SCRAMJET_VERSER2_GUEST_PEER_ID: `sth.${runHubName}.guest`,
        SCRAMJET_VERSER2_GUEST_ROUTE_DOMAIN: `sth.${runHubName}.scramjet.internal`,
        SCRAMJET_VERSER2_BROKER_PEER_ID: `sth.${runHubName}.broker`,
        SCRAMJET_VERSER2_BROKER_TARGET_DOMAIN: `manager.${managerId}.scramjet.internal`,
        SCRAMJET_VERSER2_RUNNER_HOST_PUBLIC_URL: `https://127.0.0.1:${runnerHostPort}`,
        SCRAMJET_VERSER2_RUNNER_HOST_BROKER_PEER_ID: `sth.${runHubName}.runner.broker`,
        SCRAMJET_VERSER2_RUNNER_HOST_IDENTITY_DIR: `${hubDir}/verser2-runner-host`,
        SCRAMJET_VERSER2_RUNNER_HOST_ALLOW_LOCAL_PEERS: "true",
    };
    if (this.resources.aggNativeManagedHub) {
        hubEnv.SCRAMJET_CPM_URL = undefined;
        hubEnv.SCRAMJET_PLATFORM_API = undefined;
    }

    const hubClientTls = (this.resources.aggVerser2HubClientTls as Record<string, { certFile: string; keyFile: string }> | undefined)?.[hubName];
    if (hubClientTls) {
        hubEnv.SCRAMJET_VERSER2_CERT_FILE = hubClientTls.certFile;
        hubEnv.SCRAMJET_VERSER2_KEY_FILE = hubClientTls.keyFile;
    } else if (this.resources.aggVerser2UseLocalhost === true) {
        // Explicitly remove any ambient client credentials for the
        // server-authenticated-only scenario.
        hubEnv.SCRAMJET_VERSER2_CERT_FILE = undefined;
        hubEnv.SCRAMJET_VERSER2_KEY_FILE = undefined;
    }

    // If we have verser2 CA, pass it
    if (this.resources.aggVerser2CA) {
        const caPath = resolve(hubDir, "verser2-ca.pem");

        writeFileSync(caPath, this.resources.aggVerser2CA);
        hubOpts.push(`--verser2-ca-file=${caPath}`);
        hubEnv.SCRAMJET_VERSER2_CA_FILE = caPath;
    }

    try {
        const proc = await spawnProcess(cmd, hubOpts, undefined, 20_000, hubEnv, this.scenarioLifecycle);
        const apiBase = `http://127.0.0.1:${apiPort}/api/v1`;

        aggregationProcesses(this).push(proc);

        if (this.resources.aggNativeManagedHub) {
            this.resources.aggHubs = { [hubName]: { process: proc, apiBase } };
            this.resources.aggHubCount = 1;
            return;
        }

        await waitForGet(apiBase, "version", 30_000);
        const startupConfig = JSON.parse(readFileSync(startupConfigAbsolute, "utf8"));
        const requiredInstanceNames = (startupConfig.sequences || [])
            .filter((sequence: any) => sequence.required === true)
            .map((sequence: any) => sequence.instanceName)
            .filter((name: unknown): name is string => typeof name === "string" && name.length > 0);
        await waitForRequiredHubInstances(
            apiBase,
            requiredInstanceNames,
            proc,
            this.resources.aggMMApiBase,
            this.resources.aggManagerId,
            this.scenarioLifecycle,
            20_000,
            this.resources.aggSkipRpcReadinessProbe === true,
        );

        if (!this.resources.aggHubs) {
            this.resources.aggHubs = {};
        }

        this.resources.aggHubs[hubName] = {
            process: proc,
            apiBase,
            client: new HostClient(apiBase),
        };
        this.resources.aggHubCount = (this.resources.aggHubCount || 0) + 1;
    } catch (e) {
        assert.fail(`Hub ${hubName} failed to start: ${(e as Error).message}`);
    }
});

When("a certificate-free external Broker is rejected by the aggregation MultiManager", async function(this: CustomWorld) {
    const caFile = String(this.resources.aggVerser2AdmissionCaFile || "");
    const hostUrl = String(this.resources.aggVerser2PublicUrl || "");
    assert.ok(caFile && hostUrl, "Scenario-owned MultiManager TLS trust and endpoint must be configured first");
    const broker = createVerserBroker({
        hostUrl,
        brokerId: `bdd-cert-free-rejected-${this.resources.aggManagerId}`,
        // CA-only TLS options verify the server but deliberately present no client identity.
        tls: { ca: readFileSync(caFile, "utf8") },
    });
    this.resources.aggAdmissionBroker = broker;
    try {
        await assert.rejects(broker.connect());
    } finally {
        await broker.close("mTLS admission assertion complete").catch(() => undefined);
        delete this.resources.aggAdmissionBroker;
    }
});

When("a certificate-free external Broker is accepted by the aggregation MultiManager", async function(this: CustomWorld) {
    const caFile = String(this.resources.aggVerser2AdmissionCaFile || "");
    const hostUrl = String(this.resources.aggVerser2PublicUrl || "");
    assert.ok(caFile && hostUrl, "Scenario-owned MultiManager TLS trust and endpoint must be configured first");
    const broker = createVerserBroker({
        hostUrl,
        brokerId: `bdd-cert-free-accepted-${this.resources.aggManagerId}`,
        tls: { ca: readFileSync(caFile, "utf8") },
    });
    this.resources.aggAdmissionBroker = broker;
    try {
        await broker.connect();
    } finally {
        await broker.close("one-way TLS admission assertion complete").catch(() => undefined);
        delete this.resources.aggAdmissionBroker;
    }
});

Given("I wait for hubs to register with the Manager", { timeout: 15000 }, async function (
    this: CustomWorld
) {
    const client = new ClientUtils((this.resources.aggMMClient as MultiManagerClient).apiBase);
    const managerId = this.resources.aggManagerId as string;
    const expectedHubCount = this.resources.aggHubCount || 0;
    const expectedHubNames = Object.keys((this.resources.aggHubs as Record<string, unknown>) || {});
    const diagnostics = managerLifecycleLog(this);
    const wait = diagnostics.waitingForHubs(managerId, expectedHubNames, expectedHubCount);
    const deadline = Date.now() + 12_000;
    let lastResponse: unknown;
    let lastSequences: unknown;
    let lastInstances: unknown;
    let lastHttpStatus: number | undefined;
    let lastTransportErrorCode: string | undefined;
    let lastClientErrorCode: string | undefined;
    let lastEndpoint = "list";
    let unmetCondition = `fewer than ${expectedHubCount} hubs are registered`;
    let failureLogged = false;

    const logFailure = (operation: string, error?: unknown) => {
        if (failureLogged) return;
        failureLogged = true;
        const observed = Array.isArray(lastResponse) ? lastResponse : [];
        diagnostics.failure({
            operation,
            managerId,
            endpoint: lastEndpoint,
            unmetCondition,
            endpointOutcome: { status: lastHttpStatus, error, transportCode: lastTransportErrorCode, clientCode: lastClientErrorCode },
            processes: managerProcesses(this),
            lifecycle: this.scenarioLifecycle,
            registration: {
                expectedHubCount: wait.expectedHubCount,
                expectedHubNames: wait.expectedHubNames,
                observedHubs: observedHubStates(this, observed),
                sequenceCount: Array.isArray(lastSequences) ? lastSequences.length : "NOT QUERIED",
                instanceCount: Array.isArray(lastInstances) ? lastInstances.length : "NOT QUERIED",
                attempts: wait.attempts,
                elapsedMs: Date.now() - wait.startedAt,
                lastHttpStatus,
                lastTransportErrorCode,
                lastClientErrorCode,
            },
        });
    };

    try {
        while (Date.now() < deadline) {
            wait.attempts++;
            try {
                lastEndpoint = "list";
                lastResponse = await client.get<any>(`cpm/${managerId}/api/v1/list`);
            } catch (error) {
                const outcome = safeEndpointOutcome(error);
                lastHttpStatus = outcome.status ?? undefined;
                lastTransportErrorCode = outcome.transportCode ?? undefined;
                lastClientErrorCode = outcome.clientCode ?? undefined;
                if (!isExpectedReadinessError(error)) {
                    unmetCondition = "hub list request failed";
                    logFailure("GET Manager list", error);
                    throw error;
                }
                await sleep(50);
                continue;
            }
            lastHttpStatus = 200;
            lastTransportErrorCode = undefined;
            lastClientErrorCode = undefined;

            const hubs = Array.isArray(lastResponse) ? lastResponse : [];

            if (hubs.length >= expectedHubCount) {
                // Verify each hub has an active Verser2 route before proceeding.
                // isConnectionActive reflects STHController.isConnectionActive which
                // calls brokerTransport.isRouteReady(routeDomain) — true only after
                // the Verser2 route subscription handshake completes.
                const allActive = hubs.every((h: any) => h.isConnectionActive === true);

                if (allActive) {
                    unmetCondition = `waiting for at least ${expectedHubCount} Manager sequences and instances`;
                    try {
                        lastEndpoint = "all_sequences";
                        lastSequences = await client.get<any>(`cpm/${managerId}/api/v1/all_sequences`);
                        lastHttpStatus = 200;
                        lastEndpoint = "instances";
                        lastInstances = await client.get<any>(`cpm/${managerId}/api/v1/instances`);
                        lastHttpStatus = 200;
                        const sequences = Array.isArray(lastSequences) ? lastSequences : [];
                        const instances = Array.isArray(lastInstances) ? lastInstances : [];
                        if (sequences.length >= expectedHubCount && instances.length >= expectedHubCount) {
                            diagnostics.hubRegistrationComplete(managerId, wait, {
                                observedHubs: observedHubStates(this, hubs),
                                sequenceCount: sequences.length,
                                instanceCount: instances.length,
                                lastHttpStatus,
                                lastTransportErrorCode,
                                lastClientErrorCode,
                            });
                            return;
                        }
                        if (sequences.length < expectedHubCount) {
                            unmetCondition = `Manager sequence count ${sequences.length} is below expected count ${expectedHubCount}`;
                        } else if (instances.length < expectedHubCount) {
                            unmetCondition = `Manager instance count ${instances.length} is below expected count ${expectedHubCount}`;
                        }
                    } catch (error) {
                        const outcome = safeEndpointOutcome(error);
                        lastHttpStatus = outcome.status ?? undefined;
                        lastTransportErrorCode = outcome.transportCode ?? undefined;
                        lastClientErrorCode = outcome.clientCode ?? undefined;
                        if (!isExpectedReadinessError(error)) {
                            unmetCondition = `Manager ${lastEndpoint} request failed`;
                            logFailure("GET Manager inventory", error);
                            throw error;
                        }
                    }
                } else {
                    unmetCondition = "one or more registered Hubs do not have an active route";
                }
            } else {
                unmetCondition = `registered Hub count ${hubs.length} is below expected count ${expectedHubCount}`;
            }

            await sleep(50);
        }

        const error = new Error(`Expected ${expectedHubCount} Hubs to register with active routes and inventory before the readiness deadline.`);
        logFailure("Wait for Hub registration");
        assert.fail(error.message);
    } catch (error) {
        logFailure("Wait for Hub registration", error);
        throw error;
    } finally {
        client.dispose();
    }
});

// =========================================================================
// When steps
// =========================================================================

When("I query the Manager {string} through the MultiManager proxy", async function (
    this: CustomWorld,
    endpoint: string
) {
    await queryManagerProxy(this, endpoint);
});

When("I send a {string} request through the aggregation Manager proxy to {string} with headers {string}", async function (
    this: CustomWorld,
    method: string,
    endpoint: string,
    headersJson: string
) {
    this.response = await rawHttpRequest(
        method,
        aggregationManagerProxyUrl(this, endpoint),
        undefined,
        JSON.parse(headersJson) as Record<string, string>
    );
});

When("I send a {string} request through the aggregation Manager proxy to {string} with body {string} and headers {string}", async function (
    this: CustomWorld,
    method: string,
    endpoint: string,
    body: string,
    headersJson: string
) {
    await sendAggregationManagerProxyRequest(this, method, endpoint, body, headersJson);
});

When("I eventually send a {string} request through the aggregation Manager proxy to {string} with body {string} and headers {string}", { timeout: 20000 }, async function (
    this: CustomWorld,
    method: string,
    endpoint: string,
    body: string,
    headersJson: string
) {
    const deadline = Date.now() + 15_000;
    let lastError: Error | undefined;
    let lastStatus: number | undefined;

    while (Date.now() < deadline) {
        try {
            await sendAggregationManagerProxyRequest(this, method, endpoint, body, headersJson);
            lastStatus = this.response?.status;

            if (lastStatus === 200) {
                return;
            }
        } catch (error) {
            lastError = error as Error;
        }

        await sleep(50);
    }

    throw new Error(
        `Timed out waiting for ${method} ${endpoint} to return 200; ` +
        `last status: ${lastStatus ?? "none"}; last error: ${lastError?.message || "none"}`
    );
});

When("I send a {string} request through the aggregation MultiManager root to {string} with body {string} and headers {string}", async function (
    this: CustomWorld,
    method: string,
    endpoint: string,
    body: string,
    headersJson: string
) {
    this.response = await rawHttpRequest(
        method,
        aggregationRootUrl(this, endpoint),
        body,
        JSON.parse(headersJson) as Record<string, string>
    );
});

When("I send a {string} request to aggregation hub {string} at {string} with headers {string}", async function (
    this: CustomWorld,
    method: string,
    hubName: string,
    endpoint: string,
    headersJson: string
) {
    this.response = await rawHttpRequest(
        method,
        aggregationHubUrl(this, hubName, endpoint),
        undefined,
        JSON.parse(headersJson) as Record<string, string>
    );
});

When("source sequence {string} calls target sequence {string} through the aggregation Manager", async function (
    this: CustomWorld,
    sourceInstanceName: string,
    targetInstanceName: string
) {
    const sourceHubName = sourceInstanceName.startsWith("hub-2-") ? "hub-2" : "hub-1";
    const targetHubName = targetInstanceName.startsWith("hub-2-") ? "hub-2" : "hub-1";
    const sourceHub = encodeURIComponent(sourceHubName);
    const targetHub = encodeURIComponent(targetHubName);
    const targetInstance = encodeURIComponent(targetInstanceName);

    await waitForSourceTargetReadiness(
        this,
        sourceHubName,
        sourceInstanceName,
        targetHub,
        targetInstance,
    );

    this.response = await rawHttpRequest(
        "POST",
        aggregationManagerProxyUrl(this, `/sth/${sourceHubName}/instance/${sourceInstanceName}/rpc/test/call-target?sourceHub=${sourceHub}&targetHub=${targetHub}&targetInstance=${targetInstance}`),
        String(this.resources.aggSequenceRpcPayload || "sequence-to-sequence"),
        { "Content-Type": "text/plain" }
    );
});

Then("the cross-Hub sequence RPC response matches its unique request", async function(this: CustomWorld) {
    assert.ok(this.response, "No cross-Hub sequence RPC response was recorded");
    const body = await this.response.text();
    const payload = String(this.resources.aggSequenceRpcPayload || "");
    assert.match(payload, /^cross-hub-(?:mtls|one-way-tls)-\d+-[a-f0-9]+$/);
    assert.equal(this.response.status, 200);
    assert.equal(body, `POST /abc ${payload}`);
});

async function waitForSourceTargetReadiness(
    world: CustomWorld,
    sourceHub: string,
    sourceInstance: string,
    targetHub: string,
    targetInstance: string,
    timeoutMs = 15_000,
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let lastStatus: number | undefined;
    let lastBody = "";
    let lastError: Error | undefined;
    const endpoint = `/sth/${sourceHub}/instance/${sourceInstance}/rpc/test/call-target-ready?targetHub=${targetHub}&targetInstance=${targetInstance}`;

    while (Date.now() < deadline) {
        try {
            const response = await rawHttpRequest("GET", aggregationManagerProxyUrl(world, endpoint), undefined, {});
            lastStatus = response.status;
            lastBody = await response.text();
            if (isSuccessfulReadinessResponse(response.status, lastBody)) return;
            if (!isTransientReadinessStatus(response.status)) {
                throw new Error(
                    `Readiness probe returned unexpected response status/body ${response.status}/${JSON.stringify(lastBody)}`
                );
            }
        } catch (error) {
            lastError = error as Error;
            if (!isExpectedReadinessError(error)) throw error;
        }
        await sleep(50);
    }

    throw new Error(
        `Timed out waiting for source sequence ${sourceInstance} to reach target ${targetInstance}; ` +
        `last status: ${lastStatus ?? "none"}; last body: ${JSON.stringify(lastBody)}; ` +
        `last error: ${lastError?.message || "none"}`
    );
}

When("I query hub {string} for its sequences", async function (
    this: CustomWorld,
    hubName: string
) {
    const hubs = this.resources.aggHubs as Record<string, any> || {};
    const hub = hubs[hubName];

    if (!hub) {
        this.resources.aggHubResponse = null;
        this.resources.aggHubError = new Error(`Hub ${hubName} not found`);
        return;
    }

    try {
        const sequences = await hub.client.listSequences();
        this.resources.aggHubResponse = sequences;
        this.resources.aggHubError = null;
    } catch (e) {
        this.resources.aggHubResponse = null;
        this.resources.aggHubError = e;
    }
});

When("I query hub {string} for its instances", async function (
    this: CustomWorld,
    hubName: string
) {
    const hubs = this.resources.aggHubs as Record<string, any> || {};
    const hub = hubs[hubName];

    if (!hub) {
        this.resources.aggHubResponse = null;
        this.resources.aggHubError = new Error(`Hub ${hubName} not found`);
        return;
    }

    try {
        const instances = await hub.client.listInstances();
        this.resources.aggHubResponse = instances;
        this.resources.aggHubError = null;
    } catch (e) {
        this.resources.aggHubResponse = null;
        this.resources.aggHubError = e;
    }
});

When("aggregation hub {string} opens topic {string} with content-type {string}", async function (
    this: CustomWorld,
    hubName: string,
    topicName: string,
    contentType: string
) {
    this.resources.aggTopicStream = await aggregationHub(this, hubName).client.getTopic(topicName, {}, contentType);
});

When("aggregation topic {string} is opened on hub {string} with content-type {string}", async function (
    this: CustomWorld,
    topicName: string,
    hubName: string,
    contentType: string
) {
    this.resources.aggTopicStream = await aggregationHub(this, hubName).client.getTopic(topicName, {}, contentType);
});

When("aggregation hub {string} sends topic {string} data {string} with content-type {string}", async function (
    this: CustomWorld,
    hubName: string,
    topicName: string,
    data: string,
    contentType: string
) {
    const stream = new PassThrough({ encoding: undefined });
    const sendPromise = aggregationHub(this, hubName).client.sendTopic(topicName, stream, {}, contentType, true);

    stream.write(data);
    stream.end();

    await sendPromise;
});

When("aggregation sequence {string} on hub {string} starts with input topic {string}", async function (
    this: CustomWorld,
    sequenceName: string,
    hubName: string,
    topicName: string
) {
    const sequence = aggregationHub(this, hubName).client.getSequenceClient(sequenceName);

    this.resources.aggInstance = await sequence.start({
        appConfig: {},
        inputTopic: topicName
    });
    this.resources.aggInstanceOutput = await this.resources.aggInstance.getStream("output");
    await waitForManagerTopicActor(this, topicName, hubName, "consumer");
});

When("aggregation sequence {string} on hub {string} starts with output topic {string}", async function (
    this: CustomWorld,
    sequenceName: string,
    hubName: string,
    topicName: string
) {
    const sequence = aggregationHub(this, hubName).client.getSequenceClient(sequenceName);

    this.resources.aggInstance = await sequence.start({
        appConfig: {},
        outputTopic: topicName
    });
    await waitForManagerTopicActor(this, topicName, hubName, "provider");
});

When("aggregation instance receives input {string}", async function (this: CustomWorld, data: string) {
    assert.ok(this.resources.aggInstance, "No aggregation instance is active");

    await this.resources.aggInstance.sendStream(
        "input",
        data,
        {},
        { type: "text/plain", end: true }
    );
});

When("the aggregation Manager is restarted", { timeout: 30000 }, async function (this: CustomWorld) {
    const mmClient = this.resources.aggMMClient as MultiManagerClient;
    const client = new ClientUtils(mmClient.apiBase);
    const managerId = this.resources.aggManagerId as string;
    const oldManagerClient = this.resources.aggManagerClient;
    const diagnostics = managerLifecycleLog(this);
    const mmProcess = this.resources.aggMMProcess as ChildProcess | undefined;
    let operation = "request Manager stop";
    let endpoint = "Manager stop";

    diagnostics.restartRequested("Manager", managerId, mmProcess?.pid);

    try {
        // Stop the Manager via MultiManager API.
        await client.post(
            `cpm/${managerId}/stop`,
            undefined,
            { headers: { "content-type": "application/json" } }
        );

        // Wait for Manager to be removed from the store.
        operation = "wait for Manager removal";
        endpoint = "list";
        const stopDeadline = Date.now() + 10_000;
        let stopped = false;

        while (Date.now() < stopDeadline) {
            const managers = await client.get<any[]>("list");

            if (Array.isArray(managers) && !managers.some((m: any) => m.id === managerId)) {
                stopped = true;
                break;
            }

            await sleep(50);
        }

        assert.ok(stopped, `Expected Manager ${managerId} to stop before restart`);
        diagnostics.stopped("Manager", managerId, mmProcess?.pid);

        // Start Manager again with the same configuration (store the config for reuse).
        const managerConfig = this.resources.aggManagerConfig || {
            id: managerId,
            verser2: {
                localBroker: {
                    peerId: `manager.${managerId}.broker`,
                    routeDomain: `manager.${managerId}.scramjet.internal`,
                },
                localGuest: {
                    peerId: `manager.${managerId}.guest`,
                    routeDomain: `manager.${managerId}.scramjet.internal`,
                },
            },
        };

        operation = "start Manager";
        endpoint = "Manager start";
        const response = await mmClient.startManager(managerConfig as any);
        assert.ok(response, "Expected Manager to be restarted");
        diagnostics.managerStarted(managerId, mmProcess?.pid);
        disposeClient(oldManagerClient);
        this.resources.aggManagerClient = response;

        // Re-fetch verser2 trust material (the new Manager may have different credentials).
        try {
            const trustMaterial = await client.get<any>(`verser2/trust/${managerId}`);
            if (trustMaterial?.ca) this.resources.aggVerser2CA = trustMaterial.ca;
        } catch {
            // Keep the previous trust material; existing assertions determine whether it remains usable.
        }
    } catch (error) {
        diagnostics.failure({ managerId, operation, endpoint, unmetCondition: `${operation} did not complete`, endpointOutcome: { error }, processes: managerProcesses(this), lifecycle: this.scenarioLifecycle });
        throw error;
    } finally {
        client.dispose();
    }
});

When("the aggregation MultiManager process is restarted", { timeout: 45000 }, async function (this: CustomWorld) {
    const oldProcess = this.resources.aggMMProcess as ChildProcess | undefined;
    const cmd = this.resources.aggMMCommand as string[] | undefined;
    const mmOptions = this.resources.aggMMOptions as string[] | undefined;
    const mmEnv = this.resources.aggMMEnv as Record<string, string> | undefined;
    const mmApiBase = this.resources.aggMMApiBase as string;
    const managerId = this.resources.aggManagerId as string;
    const oldManagerClient = this.resources.aggManagerClient;
    const diagnostics = managerLifecycleLog(this);
    const managerConfig = this.resources.aggManagerConfig || {
        id: managerId,
        verser2: {
            localBroker: {
                peerId: `manager.${managerId}.broker`,
                routeDomain: `manager.${managerId}.scramjet.internal`,
            },
            localGuest: {
                peerId: `manager.${managerId}.guest`,
                routeDomain: `manager.${managerId}.scramjet.internal`,
            },
        },
    };

    assert.ok(oldProcess, "Expected aggregation MultiManager process to exist");
    assert.ok(cmd, "Expected aggregation MultiManager command to be stored");
    assert.ok(mmOptions, "Expected aggregation MultiManager options to be stored");
    assert.ok(mmEnv, "Expected aggregation MultiManager environment to be stored");

    let operation = "stop MultiManager";
    let endpoint = "MultiManager process";
    diagnostics.restartRequested("MultiManager", managerId, oldProcess.pid);
    try {
        await this.scenarioLifecycle.stop(oldProcess);
        diagnostics.stopped("MultiManager", managerId, oldProcess.pid);
        operation = "wait for MultiManager API to stop";
        endpoint = "version";
        await waitForGetFailure(mmApiBase, "version", 10_000);

        disposeClient(this.resources.aggMMClient);

        operation = "start MultiManager";
        endpoint = "MultiManager process";
        const proc = await spawnProcess(cmd, mmOptions, undefined, 15_000, mmEnv, this.scenarioLifecycle);

        this.resources.aggMMProcess = proc;
        this.resources.aggMMClient = new MultiManagerClient(mmApiBase);

        operation = "wait for MultiManager API readiness";
        endpoint = "version";
        await waitForGet(mmApiBase, "version", 20_000);
        diagnostics.apiReady(managerId, proc.pid);

        const mmClient = this.resources.aggMMClient as MultiManagerClient;
        operation = "start Manager after MultiManager restart";
        endpoint = "Manager start";
        const response = await mmClient.startManager(managerConfig as any);

        assert.ok(response, "Expected Manager to be started after MultiManager restart");
        diagnostics.managerStarted(managerId, proc.pid);

        disposeClient(oldManagerClient);
        this.resources.aggManagerClient = response;

        const client = new ClientUtils(mmApiBase);
        try {
            const trustMaterial = await client.get<any>(`verser2/trust/${managerId}`);

            if (trustMaterial?.ca) {
                this.resources.aggVerser2CA = trustMaterial.ca;
            }
        } catch {
            // The subsequent Hub registration checks distinguish usable retained trust.
        } finally {
            client.dispose();
        }
    } catch (error) {
        diagnostics.failure({ managerId, operation, endpoint, unmetCondition: `${operation} did not complete`, endpointOutcome: { error }, processes: managerProcesses(this), lifecycle: this.scenarioLifecycle });
        throw error;
    }
});

// =========================================================================
// Then steps
// =========================================================================

Then("the Manager proxy response should contain at least {int} items", { timeout: 20000 }, async function (
    this: CustomWorld,
    minCount: number
) {
    const endpoint = this.resources.aggProxyEndpoint as string | undefined;
    const deadline = Date.now() + 15_000;

    while (Date.now() < deadline) {
        if (!this.resources.aggProxyError) {
            const response = this.resources.aggProxyResponse;
            const arr = Array.isArray(response) ? response : (response?.data ? response.data : null);

            if (Array.isArray(arr) && arr.length >= minCount) {
                return;
            }
        }

        if (!endpoint) {
            break;
        }

        await sleep(50);
        await queryManagerProxy(this, endpoint);
    }

    if (this.resources.aggProxyError) {
        assert.fail(`MM proxy query failed: ${(this.resources.aggProxyError as Error).message}`);
    }

    const response = this.resources.aggProxyResponse;
    const arr = Array.isArray(response) ? response : (response?.data ? response.data : null);

    assert.ok(Array.isArray(arr), `Expected response to be an array, got ${JSON.stringify(response)}`);
    assert.ok(
        arr.length >= minCount,
        `Expected Manager proxy response to include at least ${minCount} item(s), got ${arr.length}: ${JSON.stringify(arr)}`
    );
});

Then("the hub response should contain at least {int} sequence", function (
    this: CustomWorld,
    minCount: number
) {
    if (this.resources.aggHubError) {
        assert.fail(`Direct hub query failed: ${(this.resources.aggHubError as Error).message}`);
    }

    const response = this.resources.aggHubResponse;
    const arr = Array.isArray(response) ? response : [];

    assert.ok(
        arr.length >= minCount,
        `Expected direct hub API to contain at least ${minCount} sequence(s), got ${arr.length}: ${JSON.stringify(response)}`
    );
});

Then("the hub response should contain at least {int} instance", function (
    this: CustomWorld,
    minCount: number
) {
    if (this.resources.aggHubError) {
        assert.fail(`Direct hub query failed: ${(this.resources.aggHubError as Error).message}`);
    }

    const response = this.resources.aggHubResponse;
    const arr = Array.isArray(response) ? response : [];

    assert.ok(
        arr.length >= minCount,
        `Expected direct hub API to contain at least ${minCount} instance(s), got ${arr.length}: ${JSON.stringify(response)}`
    );
});

Then("aggregation topic data should contain {string}", { timeout: 30000 }, async function (
    this: CustomWorld,
    expected: string
) {
    assert.ok(this.resources.aggTopicStream, "No aggregation topic stream is open");

    const received = await waitUntilStreamContainsBounded(this.resources.aggTopicStream, expected, 20_000);

    assert.equal(received, true);
    this.resources.aggTopicStream.destroy?.();
});

Then("aggregation instance output should contain {string}", { timeout: 30000 }, async function (
    this: CustomWorld,
    expected: string
) {
    assert.ok(this.resources.aggInstanceOutput, "No aggregation instance output stream is open");

    const received = await waitUntilStreamContainsBounded(this.resources.aggInstanceOutput, expected, 20_000);

    assert.equal(received, true);
    this.resources.aggInstanceOutput.destroy?.();
});

Then("aggregation routed input should contain {string} and routed output topic should contain {string}", { timeout: 45000 }, async function (
    this: CustomWorld,
    inputExpected: string,
    outputExpected: string
) {
    assert.ok(this.resources.aggInstanceOutput, "No aggregation instance output stream is open");
    assert.ok(this.resources.aggTopicStream, "No aggregation topic stream is open");

    const waitForExactPayload = (stream: NodeJS.ReadableStream, expected: string): Promise<void> =>
        new Promise((resolve, reject) => {
            const chunks: Buffer[] = [];
            let receivedBytes = 0;
            const cleanup = () => {
                clearTimeout(timer);
                stream.off("data", onData);
                stream.off("end", onEnd);
                stream.off("error", onError);
            };
            const onData = (chunk: Buffer | string) => {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
                receivedBytes += chunks[chunks.length - 1].length;
                if (receivedBytes >= Buffer.byteLength(expected)) {
                    cleanup();
                    try {
                        assert.equal(Buffer.concat(chunks).toString("utf8"), expected);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                }
            };
            const onEnd = () => {
                cleanup();
                reject(new Error(`Stream ended before complete payload ${JSON.stringify(expected)}`));
            };
            const onError = (error: Error) => {
                cleanup();
                reject(error);
            };
            const timer = setTimeout(() => {
                cleanup();
                reject(new Error(`Stream did not deliver complete payload ${JSON.stringify(expected)} before timeout`));
            }, 20_000);
            stream.on("data", onData);
            stream.on("end", onEnd);
            stream.on("error", onError);
        });

    const results = await Promise.allSettled([
        waitForExactPayload(this.resources.aggInstanceOutput, inputExpected),
        waitForExactPayload(this.resources.aggTopicStream, outputExpected)
    ]);

    this.resources.aggInstanceOutput.destroy?.();
    this.resources.aggTopicStream.destroy?.();

    const failures = results
        .map((result, index) => result.status === "rejected"
            ? `${index === 0 ? "routed input" : "routed output"}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`
            : null)
        .filter(Boolean);

    assert.deepEqual(failures, []);
});
