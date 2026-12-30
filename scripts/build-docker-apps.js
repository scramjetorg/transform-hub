#!/usr/bin/env node
"use strict";

const { execFileSync, spawnSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OWN_MANIFESTS = new Set(["package.json", "packages/sth/package.json", "packages/multi-manager/package.json"]);
const OWN_FILES = new Set([
    "scripts/build-docker-apps.js", "scripts/test/docker-build-staging.spec.js",
    "scripts/test/build-all.spec.js", "scripts/test/release-align.spec.js", "scripts/bump_docker_images.sh"
]);
const NEW_EXTENSION = /\.(?:ts|tsx|js|cjs|mjs|json|py|sh|yaml|yml)$/i;
const GENERATED = /(?:^|\/)(?:node_modules|dist|coverage|__pypackages__|\.bic_cache|\.cache|\.ava-[^/]+|build|generated)(?:\/|$)/;
const DOCUMENTATION = /(?:^|\/)(?:docs?|tests?|__tests__|codemap)(?:\/|$)|(?:\.md|\.spec\.[^/]+|\.test\.[^/]+)$/i;
const SENSITIVE = /(?:^|\/)(?:\.env[^/]*|\.npmrc|[^/]*(?:credential|secret|private[-_]?key)[^/]*|[^/]+\.(?:key|pem|p12|pfx|crt|cer))$/i;
const CONTROL = /(?:^|\/)(?:scripts\/|package(?:-lock)?\.json$|tsconfig[^/]*\.json$|Dockerfile[^/]*$|\.dockerignore$|\.gitattributes$|\.gitignore$|[^/]*\.config\.[^/]+$)/i;
const RUNNERS = ["@scramjet/pre-runner", "@scramjet/runner", "@scramjet/runner-bun"];
const DEBIAN_TARGETS = ["packages", "si", "multi-manager", "sth", "sth-iac"];
const VARIANTS = ["debian", "debian-slim", "alpine"];
const STH_RUNTIME_CONFIG = "docker/sth/sth.yaml";

function git(root, args, options = {}) {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", ...options });
}
function names(value) { return value.split("\0").filter(Boolean); }
function relevant(name) {
    if (OWN_FILES.has(name) || DOCUMENTATION.test(name)) return false;
    if (name.startsWith("docker/")) return /^docker\/(?:docker-bake\.hcl|base\/|build\/|multi-manager\/|sth\/|sth-iac\/|si\/)/.test(name);
    if (/^(?:packages|scripts)\//.test(name)) return !GENERATED.test(name);
    return /^(?:package(?:-lock)?\.json|\.npmrc|\.dockerignore|\.gitattributes|\.gitignore|tsconfig[^/]*\.json|LICENSE[^/]*|NOTICE[^/]*)$/i.test(name);
}
function regularPath(root, name) {
    const parts = name.split("/");
    let current = root;
    for (let i = 0; i < parts.length; i++) {
        current = path.join(current, parts[i]);
        let st;
        try { st = fs.lstatSync(current); } catch (error) { if (error.code === "ENOENT") return null; throw error; }
        if (st.isSymbolicLink() || (i < parts.length - 1 && !st.isDirectory()) || (i === parts.length - 1 && !st.isFile())) {
            throw new Error(`Unsafe non-regular input: ${name}`);
        }
    }
    return current;
}
function callerManifestOnly(root, name, file) {
    if (!file) return false;
    try {
        const old = JSON.parse(git(root, ["show", `HEAD:${name}`]));
        const current = JSON.parse(fs.readFileSync(file, "utf8"));
        const index = JSON.parse(git(root, ["show", `:${name}`]));
        for (const obj of [old, current, index]) {
            if (obj.scripts) { delete obj.scripts["build:docker"]; delete obj.scripts["prebuild:docker"]; }
        }
        return JSON.stringify(old) === JSON.stringify(current) && JSON.stringify(old) === JSON.stringify(index);
    } catch { return false; }
}

// Inspects both index and worktree without modifying either. Each overlay has
// final worktree bytes, including when staged bytes differ from those bytes.
function selectSnapshotInputs(root, { allowDirty = false } = {}) {
    const changed = new Set([
        ...names(git(root, ["diff", "--name-only", "--no-renames", "-z", "HEAD", "--"])),
        ...names(git(root, ["diff", "--cached", "--name-only", "--no-renames", "-z", "--"])),
        ...names(git(root, ["ls-files", "--others", "--exclude-standard", "-z"]))
    ]);
    const entries = names(git(root, ["ls-tree", "-r", "-z", "HEAD"]));
    const tracked = new Map(entries.map((entry) => {
        const tab = entry.indexOf("\t");
        return [entry.slice(tab + 1), entry.slice(0, tab).split(" ")[0]];
    }));
    const overlays = [];
    for (const name of [...changed].sort()) {
        if (!relevant(name)) continue;
        const file = regularPath(root, name);
        if (tracked.has(name) && !["100644", "100755"].includes(tracked.get(name))) throw new Error(`Unsafe tracked input type: ${name}`);
        if (OWN_MANIFESTS.has(name) && callerManifestOnly(root, name, file)) continue;
        if (SENSITIVE.test(name)) throw new Error(`Sensitive changed input is not supported: ${name}`);
        if (!allowDirty) throw new Error(`Changed build input: ${name}; commit it or use --allow-dirty where supported`);
        if (name === STH_RUNTIME_CONFIG) {
            if (!tracked.has(name) || !file) throw new Error(`The tracked runtime config must remain a regular file: ${name}`);
            overlays.push({ name, data: fs.readFileSync(file), mode: fs.statSync(file).mode & 0o777 });
            continue;
        }
        if (!name.startsWith("packages/") || CONTROL.test(name)) throw new Error(`Changed build control cannot be overlaid: ${name}`);
        if (!tracked.has(name)) {
            try {
                git(root, ["check-ignore", "--no-index", "-q", "--", name], { stdio: "ignore" });
                throw new Error(`Ignored input cannot be overlaid: ${name}`);
            } catch (error) {
                if (error.status !== 1) throw error;
            }
        }
        if (!tracked.has(name) && (!/^packages\/[^/]+\/src\//.test(name) && !/^packages\/runner-python\/python\//.test(name) || !NEW_EXTENSION.test(name))) {
            throw new Error(`Unsupported new package input: ${name}`);
        }
        overlays.push({ name, data: file ? fs.readFileSync(file) : null, mode: file ? fs.statSync(file).mode & 0o777 : null });
    }
    return overlays;
}

// The destination must be a fresh directory owned by this invocation. Archive
// HEAD, then overlay only the selected final bytes; never copy a live tree.
function applyOverlays(snapshot, overlays) {
    for (const { name, data, mode } of overlays) {
        regularPath(snapshot, name);
        const destination = path.join(snapshot, name);
        if (data === null) {
            fs.rmSync(destination, { force: true });
        } else {
            fs.mkdirSync(path.dirname(destination), { recursive: true });
            fs.writeFileSync(destination, data, { mode });
            fs.chmodSync(destination, mode);
        }
    }
}

function createSnapshot(root, runDir, overlays, { dirty = true } = {}) {
    const snapshot = path.join(runDir, "snapshot");
    const archive = path.join(runDir, "head.tar");
    fs.mkdirSync(snapshot);
    git(root, ["archive", "--format=tar", `--output=${archive}`, "HEAD"]);
    execFileSync("tar", ["-xf", archive, "-C", snapshot]);
    fs.unlinkSync(archive);
    applyOverlays(snapshot, overlays);
    const env = {
        ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Local Docker Snapshot", GIT_AUTHOR_EMAIL: "snapshot@localhost",
        GIT_COMMITTER_NAME: "Local Docker Snapshot", GIT_COMMITTER_EMAIL: "snapshot@localhost",
        GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z"
    };
    for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"]) delete env[key];
    git(snapshot, ["init", "-q", "--template=", "--initial-branch=local-snapshot"], { env });
    git(snapshot, ["add", "-f", "--all", "--", "."], { env });
    const tree = git(snapshot, ["write-tree"], { env }).trim();
    let head;
    if (dirty) {
        head = git(snapshot, ["commit-tree", tree, "-m", "Local Docker snapshot"], { env }).trim();
    } else {
        if (overlays.length || tree !== git(root, ["rev-parse", "HEAD^{tree}"]).trim()) throw new Error("Clean archive tree differs from HEAD");
        head = git(root, ["rev-parse", "HEAD"]).trim();
        git(snapshot, ["fetch", "-q", "--no-tags", path.resolve(root), head], { env });
    }
    git(snapshot, ["update-ref", "HEAD", head], { env });
    return { snapshot, tree, head };
}

async function verifyCandidate(release, bundleDir, { version, head, tree, dirty = false }) {
    const bundle = JSON.parse(fs.readFileSync(path.join(bundleDir, "manifest.json"), "utf8"));
    await release.verifyBundle({
        bundle, bundleDir, expectedVersion: version, expectedBranch: `release/${version}`,
        expectedCandidateHead: head, expectedCandidateTree: tree,
        ...(dirty ? {} : { expectedRepository: "scramjetorg/transform-hub" })
    });
    if (dirty && (bundle.repository !== "local/dirty" || bundle.source?.sha !== head || bundle.identity?.source?.sha !== head)) {
        throw new Error("Dirty candidate identity does not match the local snapshot");
    }
    return bundle;
}

function verifyCandidateIsolated(releasePath, bundleDir, bindings, env) {
    const script = "const h=require(process.argv[1]); h.verifyCandidate(require(process.argv[2]),process.argv[3],JSON.parse(process.argv[4])).catch(e=>{console.error(e.message);process.exitCode=1;});";
    const result = spawnSync(process.execPath, ["-e", script, __filename, releasePath, bundleDir, JSON.stringify(bindings)], { env, encoding: "utf8" });
    if (result.error || result.status !== 0) throw new Error(`Candidate verification failed: ${String(result.stderr || result.error?.message || result.signal || result.status).trim()}`);
}

// Operates only on the private archive, never on the caller's dist or index.
// Explicit candidates are verified separately and never trigger this function.
function candidateEnvironment(base, snapshot, runDir) {
    const env = { ...base };
    for (const key of ["NO_BUILD", "NO_COPY_DIST", "NO_WORKSPACE", "NO_INSTALL", "LOCAL_PACKAGES", "LOCAL_COPY", "FLAT_PACKAGES", "MAKE_PUBLIC"]) delete env[key];
    env.WORKSPACE_ROOT = snapshot;
    env.OUT_DIR = path.join(snapshot, "dist");
    env.TMPDIR = path.join(runDir, "tmp");
    return env;
}

async function createCandidate(root, runDir, identity, { dirty = false, environment = process.env } = {}) {
    const { snapshot, head, tree } = identity;
    if (git(snapshot, ["rev-parse", "HEAD"]).trim() !== head || git(snapshot, ["rev-parse", "HEAD^{tree}"]).trim() !== tree) {
        throw new Error("Snapshot Git identity mismatch");
    }
    if (!dirty && (git(root, ["rev-parse", "HEAD"]).trim() !== head || git(root, ["rev-parse", "HEAD^{tree}"]).trim() !== tree)) {
        throw new Error("Clean candidate must match source HEAD and tree");
    }
    const version = JSON.parse(fs.readFileSync(path.join(snapshot, "package.json"), "utf8")).version;
    const bootstrapNpm = path.join(root, "node_modules/npm/bin/npm-cli.js");
    const childEnv = candidateEnvironment(environment, snapshot, runDir);
    fs.mkdirSync(childEnv.TMPDIR, { recursive: true });
    const invoke = (program, args, options = {}) => execFileSync(program, args, {
        cwd: snapshot, stdio: "inherit", env: childEnv, ...options
    });
    invoke(process.execPath, [bootstrapNpm, "ci"]);
    const npm = path.join(snapshot, "node_modules/npm/bin/npm-cli.js");
    invoke(process.execPath, [npm, "run", "prepare:release", "--workspace", "@scramjet/runner-python"]);
    invoke(process.execPath, ["scripts/build-all.js", "-w", "release", "--ts-config", "tsconfig.build.json"], {
        env: { ...childEnv, FLAT_PACKAGES: "true", MAKE_PUBLIC: "true", NO_INSTALL: "true" }
    });
    const npmVersion = execFileSync(process.execPath, [npm, "--version"], { cwd: snapshot, encoding: "utf8", env: childEnv }).trim();
    const release = require(path.join(snapshot, "scripts/release-main.js"));
    const bundleDir = path.join(runDir, "oci-bundle");
    await release.createBundle({
        packagesDir: path.join(snapshot, "dist"), outputDir: bundleDir, version,
        branch: `release/${version}`, headSha: head, treeSha: tree, sourceSha: head,
        node: process.version, npm: npmVersion,
        repository: dirty ? "local/dirty" : "scramjetorg/transform-hub",
        runner: (program, args, opts) => execFileSync(program, args, { ...opts, env: childEnv })
    });
    verifyCandidateIsolated(path.join(snapshot, "scripts/release-main.js"), bundleDir, { version, head, tree, dirty }, childEnv);
    invoke(process.execPath, ["packages/runner-python/scripts/assert-pack-artifact.js", path.join(bundleDir, "tarballs", `scramjet-runner-python-${version}.tgz`)]);
    return { bundleDir, version };
}

function parseArgs(args, env = process.env) {
    let target;
    let dirty = false;
    for (const arg of args) {
        if (arg === "--allow-dirty" && !dirty) dirty = true;
        else if (["sth", "multi-manager", "--with-runners", ...VARIANTS, "matrix"].includes(arg) && !target) target = arg;
        else throw new Error(`Unknown or duplicate argument: ${arg}`);
    }
    if (Object.hasOwn(env, "CANDIDATE") && dirty) throw new Error("--allow-dirty cannot be used with CANDIDATE");
    if (Object.hasOwn(env, "CANDIDATE") && !env.CANDIDATE) throw new Error("CANDIDATE must not be empty");
    return { target: target || "debian", dirty, runners: target === "--with-runners" };
}

function bakePlan({ snapshot, candidate, target, dirty, head, version, prefix = "", nonce, targets }) {
    const selected = target === "--with-runners" ? "debian" : target;
    const bakeTargets = targets || ([...VARIANTS, "matrix"].includes(selected) ? [selected] : [`${selected}-debian`]);
    const args = ["buildx", "bake", "-f", "docker/docker-bake.hcl", ...bakeTargets, "--load", `--allow=fs.read=${candidate}`];
    if (dirty) {
        if (!/^[a-f0-9]{40}$/.test(head) || !/^[a-f0-9]+$/.test(nonce || "")) throw new Error("Dirty output identity is invalid");
        const variants = selected === "matrix" ? VARIANTS : [VARIANTS.includes(selected) ? selected : "debian"];
        for (const variant of variants) for (const name of DEBIAN_TARGETS) args.push("--set", `${name}-${variant}.tags=localhost/scramjet-local/${name}:${variant}-${head}-${nonce}`);
    }
    const aliases = [];
    if (!dirty && (targets ? targets.includes("sth-debian") : ["debian", "matrix", "sth"].includes(selected))) {
        aliases.push(["scramjet-sth:debian", `scramjetorg/sth:${head}`], ["scramjet-sth:debian", "scramjetorg/sth:dev"]);
    }
    if (!dirty && (targets ? targets.includes("multi-manager-debian") : ["debian", "matrix", "multi-manager"].includes(selected))) {
        aliases.push(["scramjet-multi-manager:debian", `${prefix}scramjetorg/multimanager:${version}`]);
    }
    return { args, aliases, cwd: snapshot };
}

function runRunners(root, env, execute = execFileSync) {
    const failures = [];
    for (const name of RUNNERS) {
        try {
            execute(process.execPath, ["scripts/run-script.js", "-w", "packages", "-j", "1", "-s", name, "build:docker"], { cwd: root, env, stdio: "inherit" });
        } catch (error) {
            failures.push({ name, error });
            console.error(`[build-docker-apps] runner ${name} failed: ${error.message}`);
            if (env.SCRAMJET_RUN_SCRIPT_FAIL_FAST === "1") break;
        }
    }
    return failures;
}

async function main(args = process.argv.slice(2), env = process.env, dependencies = {}) {
    const root = dependencies.root || path.resolve(__dirname, "..");
    const execute = dependencies.execute || execFileSync;
    const options = parseArgs(args, env);
    for (const key of ["HUB_DEBIAN", "HUB_DEBIAN_SLIM", "HUB_ALPINE"]) {
        if (env[key]) throw new Error(`${key} overrides are unsupported by the guarded local builder`);
    }
    const sourceHead = git(root, ["rev-parse", "HEAD"]).trim();
    const overlays = selectSnapshotInputs(root, { allowDirty: options.dirty });
    const tempParent = path.resolve(env.SCRAMJET_DOCKER_TMPDIR || path.join(root, ".cache"));
    fs.mkdirSync(tempParent, { recursive: true });
    const runDir = fs.mkdtempSync(path.join(tempParent, "docker-apps-"));
    try {
            fs.mkdirSync(path.join(runDir, "tmp"));
            const identity = createSnapshot(root, runDir, overlays, { dirty: options.dirty });
            const version = JSON.parse(fs.readFileSync(path.join(identity.snapshot, "package.json"), "utf8")).version;
            let candidate;
            if (env.CANDIDATE) {
                candidate = path.resolve(root, env.CANDIDATE);
                const childEnv = candidateEnvironment(env, identity.snapshot, runDir);
                verifyCandidateIsolated(path.join(identity.snapshot, "scripts/release-main.js"), candidate, { ...identity, version }, childEnv);
                execute(process.execPath, ["packages/runner-python/scripts/assert-pack-artifact.js", path.join(candidate, "tarballs", `scramjet-runner-python-${version}.tgz`)], { cwd: identity.snapshot, env: childEnv, stdio: "inherit" });
            } else {
                ({ bundleDir: candidate } = await (dependencies.createCandidate || createCandidate)(root, runDir, identity, { dirty: options.dirty, environment: env }));
            }
            // Candidate creation installs and builds inside its snapshot. Bake
            // receives a separate HEAD context, without generated outputs or
            // dirty recipes. Only the captured runtime config may be overlaid.
            const bakeDir = path.join(runDir, "bake-context");
            fs.mkdirSync(bakeDir);
            const bakeIdentity = createSnapshot(root, bakeDir, [], { dirty: false });
            if (bakeIdentity.head !== sourceHead || (!options.dirty && (bakeIdentity.head !== identity.head || bakeIdentity.tree !== identity.tree))) throw new Error("Source HEAD changed during build");
            if (options.dirty) applyOverlays(bakeIdentity.snapshot, overlays.filter(({ name }) => name === STH_RUNTIME_CONFIG));
            const bakeEnv = { ...env, CANDIDATE: candidate, HUB_DEBIAN: "target:sth-debian", HUB_DEBIAN_SLIM: "target:sth-debian-slim", HUB_ALPINE: "target:sth-alpine" };
            const nonce = randomBytes(8).toString("hex");
            const failures = [];
            const failFast = env.SCRAMJET_RUN_SCRIPT_FAIL_FAST === "1";
            const attempt = (label, action) => {
                try { action(); return true; } catch (error) {
                    failures.push({ label, error });
                    console.error(`[build-docker-apps] ${label} failed: ${error.message}`);
                    return false;
                }
            };
            const bake = (targets) => {
                const plan = bakePlan({ ...identity, snapshot: bakeIdentity.snapshot, candidate, target: options.target, dirty: options.dirty, version, prefix: env.SCRAMJET_INT_REPO_PATH || "", nonce, targets });
                execute("docker", plan.args, { cwd: plan.cwd, env: bakeEnv, stdio: "inherit" });
                for (const [source, alias] of plan.aliases) execute("docker", ["tag", source, alias], { cwd: plan.cwd, env, stdio: "inherit" });
            };
            if (options.runners && options.dirty) {
                console.error("[build-docker-apps] --allow-dirty builds applications only; runner staging and images are skipped.");
                attempt("applications", () => bake());
            } else if (options.runners) {
                const staged = attempt("runner staging", () => execute(process.execPath, [path.join(root, "node_modules/npm/bin/npm-cli.js"), "run", "build:docker:stage-runner"], { cwd: root, env, stdio: "inherit" }));
                if (!staged) throw new Error("Docker build failed: runner staging");
                const multiOk = attempt("multi-manager", () => bake(["multi-manager-debian"]));
                if (multiOk || !failFast) {
                    failures.push(...runRunners(root, { ...env, SCRAMJET_DOCKER_RUNNER_STAGED: "1" }, execute));
                }
                if (!failFast || failures.length === 0) attempt("remaining applications", () => bake(["packages-debian", "si-debian", "sth-debian", "sth-iac-debian"]));
            } else {
                attempt("applications", () => bake());
            }
            if (failures.length) throw new Error(`Docker build failed: ${failures.map((entry) => entry.label || entry.name).join(", ")}`);
    } finally {
        fs.rmSync(runDir, { recursive: true, force: true });
    }
}

if (require.main === module) main().catch((error) => {
    console.error(`[build-docker-apps] ${error.message}`);
    process.exitCode = 1;
});
module.exports = { relevant, selectSnapshotInputs, createSnapshot, verifyCandidate, createCandidate, candidateEnvironment, parseArgs, bakePlan, runRunners, main };
