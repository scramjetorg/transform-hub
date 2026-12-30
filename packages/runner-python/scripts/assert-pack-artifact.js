"use strict";

const { spawnSync } = require("node:child_process");

const tarball = process.argv[2];
const npm = tarball ? null : (process.env.npm_execpath || require.resolve("npm/bin/npm-cli.js"));
const result = tarball
    ? spawnSync("tar", ["-tzf", tarball], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
    : spawnSync(process.execPath, [npm, "pack", "--dry-run", "--ignore-scripts", "--json"], { encoding: "utf8" });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(result.stderr || `artifact listing exited with ${result.status}`);

const paths = new Set(tarball
    ? result.stdout.split("\n").filter(Boolean).map(path => path.replace(/^package\//, ""))
    : JSON.parse(result.stdout)[0].files.map(({ path }) => path));
const required = [
    "runner_python/__main__.py",
    "src/runner_python/__main__.py",
    "pyproject.toml",
    "requirements.txt",
    "__pypackages__/verser2_guest_python/__init__.py"
];
const missing = required.filter((file) => !paths.has(file));
if (missing.length) throw new Error(`runner-python packed artifact is incomplete: ${missing.join(", ")}`);

if (tarball) {
    const forbidden = [...paths].filter(path => /^__pypackages__\/(?:pytest|_pytest|pytest_asyncio|pytest_timeout)(?:\/|\.py$|[-_][^/]*\.dist-info\/)/i.test(path));
    if (forbidden.length) throw new Error(`runner-python packed artifact contains test dependencies: ${forbidden.slice(0, 10).join(", ")}`);
}
process.stdout.write(`runner-python packed artifact contains ${paths.size} entries\n`);
