"use strict";

const test = require("ava").default;
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join, resolve } = require("node:path");
const { createRequire } = require("node:module");

const c8Require = createRequire(require.resolve("c8/package.json"));
const TestExclude = c8Require("test-exclude");
const runScriptRequire = createRequire(require.resolve("@npmcli/run-script/package.json"));
const PackageJson = runScriptRequire("@npmcli/package-json");

function fixture(t, files) {
    const root = mkdtempSync(join(tmpdir(), "sth-override-"));
    t.teardown(() => rmSync(root, { recursive: true, force: true }));
    for (const [name, content] of Object.entries(files)) {
        const path = join(root, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
    }
    return root;
}

test("test-exclude matches include, negative include, dotfiles and re-included excludes in sync and async scans", async (t) => {
    const root = fixture(t, {
        "src/a.ts": "", "src/.hidden.ts": "", "src/no.spec.ts": "", "src/generated/drop.ts": "",
        "src/generated/keep.ts": "", "other/out.ts": "", "src/file.js": ""
    });
    const exclude = new TestExclude({ cwd: root, extension: [".ts"], include: ["src/**/*.ts", "!**/*.spec.ts"], exclude: ["src/generated/**", "!src/generated/keep.ts"] });
    const expected = ["src/.hidden.ts", "src/a.ts", "src/generated/keep.ts"];
    t.deepEqual(exclude.globSync().sort(), expected);
    t.deepEqual((await exclude.glob()).sort(), expected);
    for (const name of expected) t.true(exclude.shouldInstrument(resolve(root, name)));
    for (const name of ["src/no.spec.ts", "src/generated/drop.ts", "other/out.ts", "src/file.js"]) t.false(exclude.shouldInstrument(resolve(root, name)));
    const pruned = new TestExclude({ cwd: root, extension: [".ts"], include: ["src/**/*.ts"], exclude: ["src/generated/**", "**/*.spec.ts"] });
    t.deepEqual(pruned.globSync().sort(), ["src/.hidden.ts", "src/a.ts"]);
    t.deepEqual((await pruned.glob()).sort(), ["src/.hidden.ts", "src/a.ts"]);
});

test("package-json discovers README, man pages and binaries through glob", async (t) => {
    const root = fixture(t, {
        "package.json": JSON.stringify({ name: "fixture", version: "1.0.0", directories: { man: "man", bin: "bin" } }),
        "README.md": "fixture readme", "man/fixture.1": "manual", "man/ignore.txt": "ignored", "bin/tool": "script"
    });
    const pkg = await PackageJson.prepare(root);
    t.is(pkg.content.readme, "fixture readme");
    t.is(pkg.content.readmeFilename, "README.md");
    t.deepEqual(pkg.content.man, ["man/fixture.1"]);
    t.is(pkg.content.bin.tool, "bin/tool");
});
