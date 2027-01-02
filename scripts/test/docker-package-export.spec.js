"use strict";

const test = require("ava").default;
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const exporter = require("../docker-package-export.js");

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "docker-export-test-"));
    t.teardown(() => fs.rmSync(root, { recursive: true, force: true }));
    const candidates = new Map();
    for (const [short, manifest] of [
        ["cli", { name: "@scramjet/cli", version: "1.0.0", dependencies: { "@scramjet/lib": "^2.0.0", "@scramjet/runner-python": "^1.0.0" }, bin: { si: "bin.js" }, scripts: { install: "node -e \"require('fs').writeFileSync('executed','yes')\"" } }],
        ["lib", { name: "@scramjet/lib", version: "2.0.0" }],
        ["python", { name: "@scramjet/runner-python", version: "1.0.0" }],
        ["unused", { name: "@scramjet/unused", version: "1.0.0" }]
    ]) {
        const build = path.join(root, `build-${short}`); const dir = path.join(build, "package");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest));
        fs.writeFileSync(path.join(dir, "bin.js"), "#!/usr/bin/env node\n");
        if (short === "python") {
            fs.mkdirSync(path.join(dir, "__pypackages__"));
            fs.writeFileSync(path.join(dir, "__pypackages__/foreign.so"), "foreign");
            fs.writeFileSync(path.join(dir, "keep.js"), "keep");
        }
        const filename = `${short}.tgz`; const source = path.join(root, filename);
        execFileSync("tar", ["-czf", source, "-C", build, "package"]);
        const integrity = `sha512-${crypto.createHash("sha512").update(fs.readFileSync(source)).digest("base64")}`;
        candidates.set(manifest.name, { version: manifest.version, filename, integrity, source, manifest });
    }
    return { root, candidates, names: new Set(candidates.keys()) };
}

test("exports a minimal app with real pinned npm and local candidate graph", (t) => {
    const { root, candidates, names } = fixture(t);
    const output = path.join(root, "si");
    const metadata = exporter.exportApp({ root: output, app: "si", packageName: "@scramjet/cli", candidates, names, tool: exporter.npmTool(), variant: "debian", bundleOuterChecksum: "sha256:outer", sha256sumsDigest: "sha256:sums" });
    const pkg = JSON.parse(fs.readFileSync(path.join(output, "package.json")));
    t.deepEqual(Object.keys(pkg.dependencies), ["@scramjet/cli"]);
    t.false(fs.existsSync(path.join(output, "tarballs")));
    t.true(fs.existsSync(path.join(output, "node_modules/@scramjet/runner-python/__pypackages__/foreign.so")));
    t.true(fs.existsSync(path.join(output, "node_modules/.bin/si")));
    t.false(fs.existsSync(path.join(output, "node_modules/@scramjet/cli/executed")));
    t.false(fs.existsSync(path.join(output, ".npm-cache")));
    t.is(metadata.schemaVersion, 1);
    t.is(metadata.bundleOuterChecksum, "sha256:outer");
    t.is(metadata.sha256sumsDigest, "sha256:sums");
    t.false(Object.hasOwn(metadata, "bundleChecksum"));
    t.deepEqual(JSON.parse(fs.readFileSync(path.join(output, "docker-build-metadata.json"))), metadata);
    t.deepEqual(metadata.candidates.map((item) => item.name).sort(), ["@scramjet/cli", "@scramjet/lib", "@scramjet/runner-python"]);
    t.deepEqual(metadata.derivation, { version: 1, exclusions: ["tarballs/"] });
    const lock = JSON.parse(fs.readFileSync(path.join(output, "package-lock.json")));
    const stray = path.join(output, "node_modules/stray"); fs.mkdirSync(stray);
    fs.writeFileSync(path.join(stray, "package.json"), JSON.stringify({ name: "@scramjet/runner-python", version: "1.0.0" }));
    lock.packages["node_modules/stray"] = { version: "1.0.0" };
    t.throws(() => exporter.inspectInstallation(output, lock, candidates, names, metadata.candidates, "@scramjet/cli"), { message: /Unaudited Python runner instance/ });
    delete lock.packages["node_modules/stray"];
    fs.rmSync(path.join(output, "node_modules/.bin/si"));
    fs.symlinkSync(path.join(root, "cli.tgz"), path.join(output, "node_modules/.bin/si"));
    t.is(lock.packages["node_modules/@scramjet/lib"].resolved, "file:tarballs/lib.tgz");
    t.throws(() => exporter.inspectInstallation(output, lock, candidates, names, metadata.candidates, "@scramjet/cli"), { message: /bin escapes/ });
});

test("Alpine derivation removes Python payload after audited install and frozen-lock replay restores it", (t) => {
    const { root, candidates, names } = fixture(t);
    const output = path.join(root, "alpine"); const tool = exporter.npmTool();
    const metadata = exporter.exportApp({ root: output, app: "si", packageName: "@scramjet/cli", candidates, names, tool, variant: "alpine", bundleOuterChecksum: "sha256:outer", sha256sumsDigest: "sha256:sums" });
    const python = "node_modules/@scramjet/runner-python";
    t.false(fs.existsSync(path.join(output, "tarballs")));
    t.false(fs.existsSync(path.join(output, python, "__pypackages__")));
    t.is(fs.readFileSync(path.join(output, python, "keep.js"), "utf8"), "keep");
    t.is(JSON.parse(fs.readFileSync(path.join(output, python, "package.json"))).name, "@scramjet/runner-python");
    t.deepEqual(metadata.derivation, { version: 1, exclusions: ["tarballs/", `${python}/__pypackages__/`] });
    const replay = path.join(root, "replay"); fs.mkdirSync(replay); fs.mkdirSync(path.join(replay, "tarballs"));
    for (const file of ["package.json", "package-lock.json"]) fs.copyFileSync(path.join(output, file), path.join(replay, file));
    for (const record of metadata.candidates) fs.copyFileSync(candidates.get(record.name).source, path.join(replay, "tarballs", record.filename));
    const lockBefore = fs.readFileSync(path.join(replay, "package-lock.json"));
    execFileSync(process.execPath, [tool.cli, "ci", "--omit=dev", "--ignore-scripts", "--strict-peer-deps", "--no-audit", "--no-fund"], { cwd: replay, stdio: "pipe" });
    t.deepEqual(fs.readFileSync(path.join(replay, "package-lock.json")), lockBefore);
    t.true(fs.existsSync(path.join(replay, python, "__pypackages__/foreign.so")));
    t.false(fs.existsSync(path.join(replay, "node_modules/@scramjet/cli/executed")));
});

test("derivation selects audited Python identities at nested and aliased locations only", (t) => {
    const { root } = fixture(t);
    const records = [
        { name: "@scramjet/runner-python", location: "node_modules/parent/node_modules/alias" },
        { name: "@scramjet/runner-python", location: "node_modules/other-python" },
        { name: "other", location: "node_modules/not-python" }
    ];
    for (const record of records) {
        fs.mkdirSync(path.join(root, record.location, "__pypackages__"), { recursive: true });
        fs.writeFileSync(path.join(root, record.location, "keep"), "keep");
    }
    const result = exporter.derivePayload(root, "alpine", records);
    t.deepEqual(result.exclusions, ["tarballs/", ...records.slice(0, 2).map((record) => `${record.location}/__pypackages__/`)]);
    for (const record of records.slice(0, 2)) {
        t.false(fs.existsSync(path.join(root, record.location, "__pypackages__")));
        t.true(fs.existsSync(path.join(root, record.location, "keep")));
    }
    t.true(fs.existsSync(path.join(root, records[2].location, "__pypackages__")));
});

test("checks original candidate ranges independently of overrides", (t) => {
    const { candidates, names } = fixture(t);
    t.throws(() => exporter.inspectRanges({ name: "app", dependencies: { "@scramjet/lib": "^3.0.0" } }, candidates, names), { message: /range mismatch/ });
    t.throws(() => exporter.inspectRanges({ name: "app", dependencies: { "@scramjet/lib": "file:elsewhere" } }, candidates, names), { message: /range mismatch/ });
    t.notThrows(() => exporter.inspectRanges({ name: "app", optionalDependencies: { alias: "npm:@scramjet/lib@^2" } }, candidates, names));
});

test("validates CLI arguments and defaults", (t) => {
    t.deepEqual(exporter.parseArgs(["--bundle-dir", "bundle", "--output-root", "out"]), { bundleDir: "bundle", outputRoot: "out", variant: "debian" });
    t.throws(() => exporter.parseArgs(["--variant"]), { message: /Invalid argument/ });
    t.throws(() => exporter.parseArgs(["--unknown", "x"]), { message: /Invalid argument/ });
});

test("derives public OFCA only from a valid production root lock entry", (t) => {
    const lock = JSON.parse(fs.readFileSync(path.join(__dirname, "../../package-lock.json")));
    const names = new Set(); const candidates = new Map();
    const approved = exporter.publicOfcaFromLock(lock, candidates, names);
    t.is(approved.resolved, `https://registry.npmjs.org/@scramjet/ofca/-/ofca-${approved.version}.tgz`);
    for (const [field, value] of [["resolved", "http://registry.npmjs.org/@scramjet/ofca/-/ofca-0.2.0.tgz"], ["version", "latest"], ["integrity", "sha512-bad"], ["dev", true], ["link", true], ["name", "spoof"]]) {
        const bad = structuredClone(lock); bad.packages["node_modules/@scramjet/ofca"][field] = value;
        t.throws(() => exporter.publicOfcaFromLock(bad, candidates, names), { message: /Invalid production root lock/ });
    }
    t.throws(() => exporter.publicOfcaFromLock(lock, new Map([["@scramjet/ofca", {}]]), names), { message: /Invalid production root lock/ });
    t.throws(() => exporter.publicOfcaFromLock(lock, candidates, new Set(["@scramjet/ofca"])), { message: /Invalid production root lock/ });
});

test("real npm exports public OFCA via the exact lock-derived override with scoped registry denied", (t) => {
    const { root, candidates, names } = fixture(t);
    const cli = candidates.get("@scramjet/cli");
    cli.manifest.dependencies["@scramjet/ofca"] = "^0.2.0";
    const dir = path.join(root, "build-cli/package");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(cli.manifest));
    execFileSync("tar", ["-czf", cli.source, "-C", path.join(root, "build-cli"), "package"]);
    cli.integrity = `sha512-${crypto.createHash("sha512").update(fs.readFileSync(cli.source)).digest("base64")}`;
    const approved = exporter.publicOfcaFromLock(JSON.parse(fs.readFileSync(path.join(__dirname, "../../package-lock.json"))), candidates, names);
    const output = path.join(root, "public-ofca");
    exporter.exportApp({ root: output, app: "si", packageName: "@scramjet/cli", candidates, names, tool: exporter.npmTool(), variant: "debian", publicOfca: approved });
    const lock = JSON.parse(fs.readFileSync(path.join(output, "package-lock.json")));
    t.like(lock.packages["node_modules/@scramjet/ofca"], approved);
    t.is(JSON.parse(fs.readFileSync(path.join(output, "node_modules/@scramjet/ofca/package.json"))).name, "@scramjet/ofca");
    const rejected = path.join(root, "wrong-integrity");
    t.throws(() => exporter.exportApp({ root: rejected, app: "si", packageName: "@scramjet/cli", candidates, names, tool: exporter.npmTool(), variant: "debian", publicOfca: { ...approved, integrity: "sha512-wrong" } }), { message: /Public OFCA lock mismatch/ });
    t.false(fs.existsSync(path.join(rejected, "node_modules")), "lock audit rejects before npm ci");
});
