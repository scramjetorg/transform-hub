"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");

const source = resolve(__dirname, "..");
function run(command, args, cwd, env = process.env) {
    return spawnSync(command, args, { cwd, env, encoding: "utf8" });
}
function file(root, name, content = "fixture") {
    const path = join(root, name);
    mkdirSync(require("node:path").dirname(path), { recursive: true });
    writeFileSync(path, content);
}

test("release prep replaces dev vendor only after successful runtime install and packed tarball is checked", (t) => {
    const root = mkdtempSync(join(tmpdir(), "python-release-pack-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const pkg = join(root, "runner-python");
    mkdirSync(join(pkg, "scripts"), { recursive: true });
    cpSync(join(source, "scripts/prepare-release.sh"), join(pkg, "scripts/prepare-release.sh"));
    cpSync(join(source, "scripts/assert-pack-artifact.js"), join(pkg, "scripts/assert-pack-artifact.js"));
    file(pkg, "scripts/install-deps.sh", '#!/usr/bin/env bash\nset -eu\ntest "$1" = --target\ntest "$#" = 2\nmkdir -p "$(dirname "$0")/../$2/verser2_guest_python"\nprintf runtime > "$(dirname "$0")/../$2/verser2_guest_python/__init__.py"\nif [[ "${FAIL_INSTALL:-0}" = 1 ]]; then exit 1; fi\n');
    file(pkg, "__pypackages__/_pytest/old.py");
    file(pkg, "keep.txt", "untouched");
    let result = run("bash", ["scripts/prepare-release.sh"], pkg, { ...process.env, FAIL_INSTALL: "1" });
    assert.notEqual(result.status, 0);
    assert.ok(existsSync(join(pkg, "__pypackages__/_pytest/old.py")));
    result = run("bash", ["scripts/prepare-release.sh"], pkg);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(pkg, "keep.txt"), "utf8"), "untouched");
    assert.ok(!existsSync(join(pkg, "__pypackages__/_pytest/old.py")));
    for (const name of ["runner_python/__main__.py", "src/runner_python/__main__.py", "pyproject.toml", "requirements.txt"]) file(pkg, name);
    file(pkg, "package.json", JSON.stringify({ name: "runner-python-fixture", version: "1.0.0", files: ["runner_python", "src/runner_python", "pyproject.toml", "requirements.txt", "__pypackages__"] }));
    const pack = () => {
        const packed = run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", root], pkg);
        assert.equal(packed.status, 0, packed.stderr);
        return join(root, JSON.parse(packed.stdout)[0].filename);
    };
    const check = (tarball) => run(process.execPath, [join(pkg, "scripts/assert-pack-artifact.js"), tarball], pkg);
    assert.equal(check(pack()).status, 0);
    for (const name of ["pytest/__init__.py", "_pytest/__init__.py", "pytest_asyncio/__init__.py", "pytest_timeout.py", "pytest_timeout-1.0.dist-info/METADATA"]) {
        file(pkg, `__pypackages__/${name}`);
        const checked = check(pack());
        assert.notEqual(checked.status, 0, name);
        assert.match(checked.stderr, /contains test dependencies/);
        rmSync(join(pkg, "__pypackages__", name.split("/")[0]), { recursive: true, force: true });
    }
});

test("candidate prepares before building and checks the bundle tarball before upload", () => {
    const workflow = readFileSync(resolve(source, "../../.github/workflows/release-candidate.yml"), "utf8");
    const steps = ["npm run prepare:release", "node scripts/build-all.js", "node scripts/release-main.js bundle", "node packages/runner-python/scripts/assert-pack-artifact.js", "Create or replace the draft GitHub release"];
    for (let i = 0; i < steps.length; i++) {
        assert.ok(workflow.includes(steps[i]));
        if (i) assert.ok(workflow.indexOf(steps[i - 1]) < workflow.indexOf(steps[i]));
    }
});

test("pre-pack overlays package assets into the real release layout", async (t) => {
    const PrePack = require("../../../scripts/lib/pre-pack.js");
    const root = mkdtempSync(join(tmpdir(), "python-prepack-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const pkg = join(root, "runner-python");
    mkdirSync(pkg);
    cpSync(join(source, "package.json"), join(pkg, "package.json"));
    for (const name of ["runner_python/__main__.py", "src/runner_python/__main__.py", "pyproject.toml", "requirements.txt", "__pypackages__/verser2_guest_python/__init__.py"]) file(pkg, name);
    file(pkg, "dist/__pypackages__/verser2_guest_python/__init__.py", "dist runtime");
    const output = join(root, "output");
    await new PrePack({ cwd: pkg, rootDir: resolve(source, "../.."), outDir: output, flatPkgs: true, noInstall: true, public: true, log: () => {} }).build();
    const built = join(output, "scramjet-runner-python");
    assert.equal(readFileSync(join(built, "__pypackages__/verser2_guest_python/__init__.py"), "utf8"), "fixture");
    const packed = run("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", root], built);
    assert.equal(packed.status, 0, packed.stderr);
    const checked = run(process.execPath, [join(source, "scripts/assert-pack-artifact.js"), join(root, JSON.parse(packed.stdout)[0].filename)], built);
    assert.equal(checked.status, 0, checked.stderr);
});
