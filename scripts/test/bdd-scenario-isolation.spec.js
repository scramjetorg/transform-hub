"use strict";

const test = require("ava").default;
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

process.env.TSX_TSCONFIG_PATH = path.resolve(__dirname, "../../bdd/tsconfig.json");
require("tsx/cjs");
const {
    assertMtlsAccepted,
    assertMtlsRejected,
    assertRustfsPrerequisite,
    createScenarioIsolation,
    privateCredentialMode,
    scenarioContainers,
} = require("../../bdd/lib/scenario-isolation");

test("Docker diagnostics exclude only the verified current runner", t => {
    const runner = "a".repeat(64);
    const other = "b".repeat(64);
    t.deepEqual(scenarioContainers([runner, other], runner), [other]);
    t.deepEqual(scenarioContainers([runner], runner), []);
    t.deepEqual(scenarioContainers([runner, other], undefined), [runner, other]);
    t.deepEqual(scenarioContainers([runner, other], runner.slice(0, 12)), [runner, other]);
});

function fakeLifecycle() {
    return {
        children: [],
        containers: [],
        cleaned: 0,
        ownChild(child, label, options) {
            this.children.push({ child, label, options });
            return child;
        },
        ownContainer(containerId, label, stop) {
            this.containers.push({ containerId, label, stop });
            return containerId;
        },
        async cleanup() {
            this.cleaned++;
        },
    };
}

function scenarioEnvironment(root) {
    return {
        ...process.env,
        SCRAMJET_BDD_RUN_ID: "scenario-isolation-test",
        SCRAMJET_BDD_CHUNK_ID: `chunk-${process.pid}`,
        SCRAMJET_BDD_ARTIFACT_ROOT: root,
        SCRAMJET_HOME: path.join(root, "host-home"),
        SCRAMJET_BDD_CONFIG_PATH: path.join(root, "host-config.json"),
    };
}

function scenarioIsolationHooksWithStubs({ dockerError, rustfsError } = {}) {
    const hookRegistrations = [];
    const calls = {
        assertDockerPrerequisite: 0,
        assertRustfsPrerequisite: 0,
        requireDockerDiagnostics: 0,
        requireRustfsDiagnostics: 0,
        createVerser2TlsCredentials: 0,
        fixtureSetup: 0,
        fixtureExerciseRoutes: 0,
        fixtureCleanup: 0,
    };

    const modulePath = require.resolve("../../bdd/support/scenario-isolation.ts");
    const supportModulePath = require.resolve("../../bdd/lib/scenario-isolation.ts");
    const fixtureModulePath = require.resolve("../../bdd/lib/runner-verser2-transport-fixture.ts");
    const cucumberPath = require.resolve("@cucumber/cucumber");

    const restore = {
        modulePath: require.cache[modulePath],
        supportModulePath: require.cache[supportModulePath],
        fixtureModulePath: require.cache[fixtureModulePath],
        cucumberPath: require.cache[cucumberPath],
    };

    try {
        delete require.cache[modulePath];
        require.cache[cucumberPath] = {
            id: cucumberPath,
            filename: cucumberPath,
            loaded: true,
            exports: {
                Before: (...args) => {
                    hookRegistrations.push(args);
                }
            }
        };
        require.cache[supportModulePath] = {
            id: supportModulePath,
            filename: supportModulePath,
            loaded: true,
            exports: {
                assertDockerPrerequisite() {
                    calls.assertDockerPrerequisite += 1;
                    if (dockerError) throw dockerError;
                },
                assertRustfsPrerequisite() {
                    calls.assertRustfsPrerequisite += 1;
                    if (rustfsError) throw rustfsError;
                },
                createScenarioIsolation: () => (calls.isolation = {
                    requireDockerDiagnostics: () => { calls.requireDockerDiagnostics += 1; },
                    requireRustfsDiagnostics: () => { calls.requireRustfsDiagnostics += 1; },
                    createVerser2TlsCredentials: () => {
                        calls.createVerser2TlsCredentials += 1;
                        return calls.tlsCredentials;
                    },
                })
            }
        };
        require.cache[fixtureModulePath] = {
            id: fixtureModulePath,
            filename: fixtureModulePath,
            loaded: true,
            exports: {
                createRunnerVerser2TransportFixture(credentials, identifiers) {
                    calls.fixture = { credentials, identifiers };
                    return {
                        async setup() {
                            calls.fixtureSetup += 1;
                        },
                        async exerciseRoutes() {
                            calls.fixtureExerciseRoutes += 1;
                        },
                        async cleanup() {
                            calls.fixtureCleanup += 1;
                            calls.fixtureCleanupResult = {
                                closeErrorCount: 0,
                                openSockets: 0,
                                rpcClosed: true,
                                brokerClosed: true,
                                transportClosed: true,
                                hostClosed: true,
                            };
                            return calls.fixtureCleanupResult;
                        },
                    };
                },
            },
        };

        require(modulePath);
    } finally {
        require.cache[modulePath] = restore.modulePath;
        if (restore.supportModulePath) {
            require.cache[supportModulePath] = restore.supportModulePath;
        } else {
            delete require.cache[supportModulePath];
        }
        if (restore.fixtureModulePath) {
            require.cache[fixtureModulePath] = restore.fixtureModulePath;
        } else {
            delete require.cache[fixtureModulePath];
        }
        if (restore.cucumberPath) {
            require.cache[cucumberPath] = restore.cucumberPath;
        } else {
            delete require.cache[cucumberPath];
        }
    }

    return {
        hookRegistrations,
        calls,
    };
}

test("scenario isolation creates an owner-scoped HOME, profile, config, artifact, environment, and port", async t => {
    const artifactRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bdd-scenario-isolation-"));
    const lifecycle = fakeLifecycle();
    const isolation = createScenarioIsolation(lifecycle, scenarioEnvironment(artifactRoot));

    try {
        const profilePath = isolation.writeProfile("control", { endpoint: "https://control.test" });
        const configPath = isolation.writeConfig({ test: true });
        const artifactPath = isolation.createArtifactDirectory("archive");
        const port = await isolation.reservePort();
        const env = isolation.environment({ CUSTOM: "value" });

        t.true(profilePath.startsWith(isolation.profilesDir));
        t.deepEqual(JSON.parse(fs.readFileSync(profilePath, "utf8")), { endpoint: "https://control.test" });
        t.deepEqual(JSON.parse(fs.readFileSync(configPath, "utf8")), { test: true });
        t.true(artifactPath.startsWith(isolation.artifactsDir));
        t.true(Number.isInteger(port) && port > 0);
        t.is(env.HOME, isolation.home);
        t.is(env.SCRAMJET_HOME, isolation.home);
        t.is(env.SCRAMJET_BDD_CONFIG_PATH, isolation.configPath);
        t.is(env.CUSTOM, "value");
        const hostileOverrides = isolation.environment({ SCRAMJET_HOME: "/host/home", SCRAMJET_BDD_CONFIG_PATH: "/host/config.json" });
        t.is(hostileOverrides.SCRAMJET_HOME, isolation.home);
        t.is(hostileOverrides.SCRAMJET_BDD_CONFIG_PATH, isolation.configPath);

        isolation.ownChild({ pid: 123 }, "fixture-child");
        isolation.ownContainer("fixture-container", "fixture-container", async () => {});
        t.true(lifecycle.children[0].options.group);
        t.is(lifecycle.containers[0].containerId, "fixture-container");
    } finally {
        await isolation.cleanup();
    }

    t.is(lifecycle.cleaned, 1);
    t.false(fs.existsSync(isolation.root));
    fs.rmSync(artifactRoot, { recursive: true, force: true });
});

test("runner Verser2 lifecycle warm-up is registered only for its tagged scenario", async t => {
    const tlsCredentials = { certFile: "cert.pem", keyFile: "key.pem" };
    const { hookRegistrations, calls } = scenarioIsolationHooksWithStubs();
    calls.tlsCredentials = tlsCredentials;
    const scenarioSetup = hookRegistrations.find(([hook]) => typeof hook === "function");
    const warmup = hookRegistrations.find(([options]) => options?.tags === "@warm-runner-verser2-lifecycle");

    t.truthy(scenarioSetup, "scenario isolation must be installed before runner Verser2 warm-up");
    t.truthy(warmup, "runner Verser2 warm-up must be a tagged Before hook");
    const world = { scenarioLifecycle: {} };
    scenarioSetup[0].call(world);
    await warmup[1].call(world);
    t.is(calls.createVerser2TlsCredentials, 1);
    t.is(calls.fixtureSetup, 1);
    t.is(calls.fixtureExerciseRoutes, 1);
    t.is(calls.fixtureCleanup, 1);
    t.deepEqual(calls.fixtureCleanupResult, {
        closeErrorCount: 0,
        openSockets: 0,
        rpcClosed: true,
        brokerClosed: true,
        transportClosed: true,
        hostClosed: true,
    });
    t.deepEqual(calls.fixture.credentials, tlsCredentials);
    t.regex(calls.fixture.identifiers.instanceId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    t.regex(calls.fixture.identifiers.hostId, /^warm-runner-/);
    t.regex(calls.fixture.identifiers.brokerId, /^warm-broker-/);
});

test("scenario mTLS control ingress is local, references files rather than credentials, and removes its PKI", async t => {
    const artifactRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bdd-scenario-mtls-"));
    const isolation = createScenarioIsolation(fakeLifecycle(), scenarioEnvironment(artifactRoot));
    let pkiDir;

    try {
        const ingress = await isolation.createMtlsControlIngress();
        pkiDir = ingress.identityDir;
        const hostConfig = ingress.hostConfig("host-control", "host.control.test");
        const managerConfig = ingress.managerConfig("manager-control", "manager.control.test");

        t.is(ingress.server.bindHost, "127.0.0.1");
        t.true(ingress.port > 0);
        t.regex(ingress.allowedFingerprint, /^[0-9A-F:]+$/);
        t.is(privateCredentialMode(ingress.server.tls.keyFile), 0o600);
        t.is(privateCredentialMode(ingress.allowedClient.keyFile), 0o600);
        t.is(hostConfig.host.tls.keyFile, ingress.server.tls.keyFile);
        t.is(managerConfig.host.identityDir, ingress.identityDir);
        t.is(managerConfig.guest.routeDomain, "manager.control.test");
        t.false(JSON.stringify(hostConfig).includes("BEGIN PRIVATE KEY"));
        t.false(JSON.stringify(managerConfig).includes("BEGIN PRIVATE KEY"));
    } finally {
        await isolation.cleanup();
    }

    t.false(fs.existsSync(pkiDir));
    fs.rmSync(artifactRoot, { recursive: true, force: true });
});

test("mTLS assertion helpers distinguish admission from rejection", async t => {
    t.is(await assertMtlsAccepted(async () => "accepted"), "accepted");
    await t.notThrowsAsync(assertMtlsRejected(async () => { throw new Error("rejected"); }));
    await t.throwsAsync(assertMtlsAccepted(async () => { throw new Error("rejected"); }), { message: /Expected mTLS client admission/ });
    await t.throwsAsync(assertMtlsRejected(async () => undefined), { message: /Expected mTLS client rejection/ });
});

test("RustFS prerequisite permits a scenario-owned service without BDD_RUSTFS_ENDPOINT", async t => {
    const previousEndpoint = process.env.BDD_RUSTFS_ENDPOINT;
    delete process.env.BDD_RUSTFS_ENDPOINT;
    let dockerChecked = 0;

    try {
        await t.notThrowsAsync(assertRustfsPrerequisite(async () => { dockerChecked++; }));
    } finally {
        if (previousEndpoint === undefined) delete process.env.BDD_RUSTFS_ENDPOINT;
        else process.env.BDD_RUSTFS_ENDPOINT = previousEndpoint;
    }

    t.is(dockerChecked, 1, "a scenario-owned RustFS needs Docker, not a pre-existing endpoint");
});

test("scenario isolation prerequisite hooks match public and requires tags", t => {
    const { hookRegistrations } = scenarioIsolationHooksWithStubs();

    const dockerHook = hookRegistrations.find(([options]) => typeof options === "object" && typeof options.tags === "string" && options.tags.includes("requires-docker-daemon"));
    const rustfsHook = hookRegistrations.find(([options]) => typeof options === "object" && typeof options.tags === "string" && options.tags.includes("requires-rustfs"));

    t.truthy(dockerHook, "expected docker prerequisite Before hook to be registered");
    t.truthy(rustfsHook, "expected rustfs prerequisite Before hook to be registered");

    t.is(hookRegistrations.filter(([options]) => typeof options === "object" && typeof options.tags === "string" && options.tags.includes("requires-docker-daemon")).length, 1, "docker prerequisite should be one hook for both legacy/public tags");
    t.is(hookRegistrations.filter(([options]) => typeof options === "object" && typeof options.tags === "string" && options.tags.includes("requires-rustfs")).length, 1, "rustfs prerequisite should be one hook for both legacy/public tags");

    t.true(dockerHook[0].tags.includes("or"), "docker tag expression should accept both docker tag spellings");
    t.true(rustfsHook[0].tags.includes("or"), "rustfs tag expression should accept both rustfs tag spellings");
    t.true(dockerHook[0].tags.includes("@requires-docker-daemon"));
    t.true(dockerHook[0].tags.includes("@docker-daemon"));
    t.true(rustfsHook[0].tags.includes("@requires-rustfs"));
    t.true(rustfsHook[0].tags.includes("@rustfs-s3"));
});

test("Docker prerequisite callback checks availability before enabling cleanup diagnostics", async t => {
    const { hookRegistrations, calls } = scenarioIsolationHooksWithStubs();
    const dockerHook = hookRegistrations.find(([options]) => options?.tags?.includes("requires-docker-daemon"));
    const world = { scenarioIsolation: { requireDockerDiagnostics: () => { calls.requireDockerDiagnostics += 1; } } };

    await dockerHook[1].call(world);

    t.is(calls.assertDockerPrerequisite, 1);
    t.is(calls.requireDockerDiagnostics, 1);
});

test("RustFS prerequisite callback checks availability before enabling cleanup diagnostics", async t => {
    const { hookRegistrations, calls } = scenarioIsolationHooksWithStubs();
    const rustfsHook = hookRegistrations.find(([options]) => options?.tags?.includes("requires-rustfs"));
    const world = { scenarioIsolation: { requireRustfsDiagnostics: () => { calls.requireRustfsDiagnostics += 1; } } };

    await rustfsHook[1].call(world);

    t.is(calls.assertRustfsPrerequisite, 1);
    t.is(calls.requireRustfsDiagnostics, 1);
});

test("prerequisite callbacks propagate availability diagnostics without enabling cleanup tracking", async t => {
    const dockerError = new Error("Docker daemon prerequisite unavailable: mounted socket required");
    const rustfsError = new Error("Docker daemon prerequisite unavailable: scenario-owned RustFS requires Docker");
    const { hookRegistrations, calls } = scenarioIsolationHooksWithStubs({ dockerError, rustfsError });
    const dockerHook = hookRegistrations.find(([options]) => options?.tags?.includes("requires-docker-daemon"));
    const rustfsHook = hookRegistrations.find(([options]) => options?.tags?.includes("requires-rustfs"));
    const world = {
        scenarioIsolation: {
            requireDockerDiagnostics: () => { calls.requireDockerDiagnostics += 1; },
            requireRustfsDiagnostics: () => { calls.requireRustfsDiagnostics += 1; }
        }
    };

    await t.throwsAsync(() => dockerHook[1].call(world), { is: dockerError });
    await t.throwsAsync(() => rustfsHook[1].call(world), { is: rustfsError });
    t.is(calls.assertDockerPrerequisite, 1);
    t.is(calls.assertRustfsPrerequisite, 1);
    t.is(calls.requireDockerDiagnostics, 0);
    t.is(calls.requireRustfsDiagnostics, 0);
});
