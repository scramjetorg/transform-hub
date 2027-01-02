#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const semver = require("semver");
const { verifyDownloadedBundle } = require("./release-tarball-bdd.js");
const { auditDockerPackageLock } = require("./lib/docker-package-audit.js");

const REPO = path.resolve(__dirname, "..");
const APPS = { si: "@scramjet/cli", "multi-manager": "@scramjet/multi-manager", sth: "@scramjet/sth" };
const VARIANTS = new Set(["debian", "debian-slim", "alpine"]);
const PUBLIC_OFCA = "@scramjet/ofca";
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
const digest = (data, algorithm = "sha256", encoding = "hex") => crypto.createHash(algorithm).update(data).digest(encoding);

function npmTool() {
    const npmManifest = require.resolve("npm/package.json");
    const version = json(npmManifest).version;
    const locked = json(path.join(REPO, "package-lock.json")).packages["node_modules/npm"].version;
    if (version !== locked) throw new Error(`Local npm ${version} does not match root lock ${locked}`);
    return { version, cli: path.join(path.dirname(npmManifest), "bin/npm-cli.js") };
}

function workspaceNames() {
    const root = json(path.join(REPO, "package.json"));
    return new Set(root.workspaces.packages.map((dir) => json(path.join(REPO, dir, "package.json")).name));
}

function publicOfcaFromLock(lock, candidates, names) {
    const entry = lock && lock.lockfileVersion === 3 && lock.packages && lock.packages[`node_modules/${PUBLIC_OFCA}`];
    if (names.has(PUBLIC_OFCA) || candidates.has(PUBLIC_OFCA) || !entry || entry.link || entry.dev || entry.devOptional || (entry.name && entry.name !== PUBLIC_OFCA) || typeof entry.version !== "string" || semver.valid(entry.version) !== entry.version || entry.resolved !== `https://registry.npmjs.org/@scramjet/ofca/-/ofca-${entry.version}.tgz` || typeof entry.integrity !== "string" || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity) || Buffer.from(entry.integrity.slice(7), "base64").toString("base64") !== entry.integrity.slice(7)) {
        throw new Error("Invalid production root lock entry for public OFCA");
    }
    return { version: entry.version, resolved: entry.resolved, integrity: entry.integrity };
}

function indexCandidates(bundleDir, manifest) {
    const nested = fs.existsSync(path.join(bundleDir, "tarballs"));
    const result = new Map();
    for (const item of manifest.tarballs) {
        const source = path.join(bundleDir, ...(nested ? ["tarballs"] : []), item.name);
        const data = fs.readFileSync(source);
        if (`sha256:${digest(data)}` !== item.sha256) throw new Error(`Candidate changed after verification: ${item.name}`);
        const pkg = JSON.parse(execFileSync("tar", ["-xOf", source, "package/package.json"], { encoding: "utf8" }));
        if (pkg.name !== item.package || pkg.version !== item.version || result.has(pkg.name)) throw new Error(`Candidate identity mismatch: ${item.name}`);
        result.set(pkg.name, { version: pkg.version, filename: item.name, integrity: `sha512-${digest(data, "sha512", "base64")}`, source, manifest: pkg });
    }
    return result;
}

function inspectRanges(pkg, candidates, names) {
    for (const section of ["dependencies", "optionalDependencies", "peerDependencies"]) {
        for (const [name, spec] of Object.entries(pkg[section] || {})) {
            let target = name; let range = spec;
            if (typeof spec === "string" && spec.startsWith("npm:")) {
                const match = /^npm:((?:@[^/]+\/)?[^@/]+)(?:@(.+))?$/.exec(spec);
                if (!match) throw new Error(`Invalid dependency alias: ${name}@${spec}`);
                target = match[1]; range = match[2] || "*";
            }
            if (!names.has(target) && !candidates.has(target)) continue;
            const candidate = candidates.get(target);
            if (!candidate || !semver.validRange(range) || !semver.satisfies(candidate.version, range)) throw new Error(`Original first-party dependency range mismatch: ${pkg.name} ${name}@${spec}`);
        }
    }
}

function contained(root, file) {
    const rel = path.relative(root, file);
    return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function inspectInstallation(root, lock, candidates, names, records, appName) {
    const modules = fs.realpathSync(path.join(root, "node_modules"));
    for (const record of records) {
        const dir = path.join(root, record.location);
        if (!fs.existsSync(dir)) {
            if (lock.packages[record.location].optional) continue;
            throw new Error(`Missing installed candidate: ${record.location}`);
        }
        if (!contained(modules, fs.realpathSync(dir))) throw new Error(`Installed candidate escapes node_modules: ${record.location}`);
        const installed = json(path.join(dir, "package.json"));
        if (installed.name !== record.name || installed.version !== candidates.get(record.name).version) throw new Error(`Installed candidate identity mismatch: ${record.location}`);
        inspectRanges(installed, candidates, names);
    }
    for (const [location, entry] of Object.entries(lock.packages)) {
        if (!location) continue;
        const dir = path.join(root, location);
        if (!fs.existsSync(dir)) { if (entry.optional) continue; throw new Error(`Missing installed package: ${location}`); }
        const real = fs.realpathSync(dir);
        if (!contained(modules, real)) throw new Error(`Installed package escapes node_modules: ${location}`);
        const installed = json(path.join(dir, "package.json"));
        if (installed.name === "@scramjet/runner-python" && !records.some((record) => record.location === location && record.name === installed.name)) throw new Error(`Unaudited Python runner instance: ${location}`);
        inspectRanges(installed, candidates, names);
    }
    const bin = path.join(modules, ".bin");
    if (fs.existsSync(bin)) for (const name of fs.readdirSync(bin)) {
        const target = fs.realpathSync(path.join(bin, name));
        if (!contained(modules, target)) throw new Error(`Installed bin escapes node_modules: ${name}`);
    }
    const app = records.find((record) => record.name === appName && record.location === `node_modules/${appName}`);
    if (!app) throw new Error(`Direct app missing from installation: ${appName}`);
    const appDir = fs.realpathSync(path.join(root, app.location));
    const appManifest = json(path.join(appDir, "package.json"));
    const bins = typeof appManifest.bin === "string" ? { [appName.split("/").pop()]: appManifest.bin } : appManifest.bin || {};
    if (!Object.keys(bins).length) throw new Error(`App has no executable: ${appName}`);
    for (const [name, target] of Object.entries(bins)) {
        if (path.basename(name) !== name || typeof target !== "string") throw new Error(`Invalid app bin: ${name}`);
        const actual = fs.realpathSync(path.join(bin, name));
        const expected = fs.realpathSync(path.resolve(appDir, target));
        if (!contained(appDir, expected) || actual !== expected) throw new Error(`App bin target mismatch: ${name}`);
    }
}

function libc() {
    if (process.platform !== "linux") return "unknown";
    const report = process.report.getReport();
    if (report.header.glibcVersionRuntime) return "glibc";
    if ((report.sharedObjects || []).some((file) => /(?:ld-musl|libc\.musl)/.test(file))) return "musl";
    return "unknown";
}

function runNpm(tool, root, args) {
    // A missing scoped candidate must not fall through to the public registry.
    const env = { ...process.env, "npm_config_@scramjet:registry": "http://127.0.0.1:1/", npm_config_audit: "false", npm_config_fund: "false", npm_config_cache: path.join(root, ".npm-cache") };
    execFileSync(process.execPath, [tool.cli, ...args], { cwd: root, env, stdio: "inherit" });
}

function derivePayload(root, variant, records) {
    const exclusions = ["tarballs/"];
    if (variant === "alpine") for (const record of records) {
        if (record.name !== "@scramjet/runner-python") continue;
        const relative = `${record.location}/__pypackages__`;
        fs.rmSync(path.join(root, relative), { recursive: true, force: true });
        exclusions.push(`${relative}/`);
    }
    fs.rmSync(path.join(root, "tarballs"), { recursive: true, force: true });
    return { version: 1, exclusions };
}

function exportApp({ root, app, packageName, candidates, names, tool, variant, bundleOuterChecksum, sha256sumsDigest, publicOfca }) {
    if (!candidates.has(packageName)) throw new Error(`Missing app candidate: ${packageName}`);
    fs.mkdirSync(root);
    const tarballs = path.join(root, "tarballs"); fs.mkdirSync(tarballs);
    for (const candidate of candidates.values()) fs.copyFileSync(candidate.source, path.join(tarballs, candidate.filename));
    const direct = `file:tarballs/${candidates.get(packageName).filename}`;
    const overrides = Object.fromEntries([...candidates].filter(([name]) => name !== packageName).map(([name, value]) => [name, `file:tarballs/${value.filename}`]));
    if (publicOfca) overrides[PUBLIC_OFCA] = publicOfca.resolved;
    writeJson(path.join(root, "package.json"), { name: `docker-export-${app}`, private: true, version: "0.0.0", dependencies: { [packageName]: direct }, overrides });
    try {
    runNpm(tool, root, ["install", "--package-lock-only", "--omit=dev", "--ignore-scripts", "--strict-peer-deps"]);
    const lockFile = path.join(root, "package-lock.json");
    const lock = json(lockFile);
    const records = auditDockerPackageLock(lock, candidates, names, publicOfca);
    if (!records.some((record) => record.name === packageName)) throw new Error(`App missing from lock: ${packageName}`);
    for (const record of records) inspectRanges(candidates.get(record.name).manifest, candidates, names);
    const used = new Set(records.map((record) => record.filename));
    for (const candidate of candidates.values()) if (!used.has(candidate.filename)) fs.rmSync(path.join(tarballs, candidate.filename));
    runNpm(tool, root, ["ci", "--omit=dev", "--ignore-scripts", "--strict-peer-deps"]);
    inspectInstallation(root, lock, candidates, names, records, packageName);
    const derivation = derivePayload(root, variant, records);
    const metadata = { schemaVersion: 1, app, package: packageName, variant, platform: process.platform, arch: process.arch, libc: libc(), node: process.version, npm: tool.version, abi: process.versions.modules, bundleOuterChecksum, sha256sumsDigest, lockChecksum: `sha256:${digest(fs.readFileSync(lockFile))}`, scriptPolicy: "ignore-scripts", derivation, candidates: records.map((record) => ({ ...record, version: candidates.get(record.name).version, integrity: candidates.get(record.name).integrity })) };
    writeJson(path.join(root, "docker-build-metadata.json"), metadata);
    return metadata;
    } finally { fs.rmSync(path.join(root, ".npm-cache"), { recursive: true, force: true }); }
}

async function exportBundle({ bundleDir, outputRoot, variant = "debian" }) {
    if (!bundleDir || !outputRoot || !VARIANTS.has(variant)) throw new Error("Expected --bundle-dir, --output-root and a supported --variant");
    const detected = libc();
    if (process.platform !== "linux" || detected !== (variant === "alpine" ? "musl" : "glibc")) throw new Error(`Variant ${variant} requires its actual target libc; detected ${process.platform}/${detected}`);
    const source = path.resolve(bundleDir); const output = path.resolve(outputRoot);
    fs.mkdirSync(output, { recursive: true });
    const previous = process.env.TMPDIR;
    let manifest;
    try { process.env.TMPDIR = output; manifest = await verifyDownloadedBundle(source); } finally { if (previous === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previous; }
    const candidates = indexCandidates(source, manifest); const names = workspaceNames(); const tool = npmTool();
    const publicOfca = publicOfcaFromLock(json(path.join(REPO, "package-lock.json")), candidates, names);
    const bundleOuterChecksum = manifest.outerChecksum;
    const sha256sumsDigest = `sha256:${digest(fs.readFileSync(path.join(source, "SHA256SUMS")))}`;
    const results = [];
    for (const [app, packageName] of Object.entries(APPS)) results.push(exportApp({ root: path.join(output, app), app, packageName, candidates, names, tool, variant, bundleOuterChecksum, sha256sumsDigest, publicOfca }));
    return results;
}

function parseArgs(args) {
    const values = {};
    for (let i = 0; i < args.length; i += 2) {
        const key = args[i];
        if (!["--bundle-dir", "--output-root", "--variant"].includes(key) || !args[i + 1] || args[i + 1].startsWith("--") || values[key]) throw new Error(`Invalid argument: ${key}`);
        values[key] = args[i + 1];
    }
    return { bundleDir: values["--bundle-dir"], outputRoot: values["--output-root"], variant: values["--variant"] || "debian" };
}

if (require.main === module) {
    Promise.resolve().then(() => exportBundle(parseArgs(process.argv.slice(2)))).then((result) => process.stdout.write(`${JSON.stringify(result)}\n`)).catch((error) => { process.stderr.write(`${error.stack || error}\n`); process.exitCode = 1; });
}

module.exports = { APPS, parseArgs, npmTool, indexCandidates, inspectRanges, inspectInstallation, derivePayload, publicOfcaFromLock, exportApp, exportBundle };
