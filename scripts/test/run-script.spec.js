/**
 * Integration coverage for workspace failure aggregation in run-script.js.
 */

"use strict";

const test = require("ava").default;
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");

const runner = resolve(__dirname, "..", "run-script.js");

function createWorkspace(t) {
	const root = mkdtempSync(join(tmpdir(), "transform-hub-run-script-"));
	const log = join(root, "executed.log");

	writeFileSync(join(root, "package.json"), JSON.stringify({
		name: "run-script-fixture-root",
		private: true,
		workspaces: ["packages/*"]
	}));

	for (const [name, exitCode] of [["first", 1], ["second", 0], ["third", 1]]) {
		const packageDir = join(root, "packages", name);
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(join(packageDir, "package.json"), JSON.stringify({
			name: `@fixture/${name}`,
			version: "1.0.0",
			scripts: {
				test: `node -e \"require('fs').appendFileSync(process.env.RUN_SCRIPT_FIXTURE_LOG, '${name}\\n'); process.exit(${exitCode})\"`
			}
		}));
	}

	t.teardown(() => rmSync(root, { force: true, recursive: true }));
	return { log, root };
}

function runWorkspace(root, log, args = [], env = {}) {
	return spawnSync(process.execPath, [runner, "--root", root, "-j", "1", ...args, "test"], {
		env: { ...process.env, ...env, RUN_SCRIPT_FIXTURE_LOG: log },
		encoding: "utf8"
	});
}

function createForwardingWorkspace(t) {
	const root = mkdtempSync(join(tmpdir(), "transform-hub-run-script-forwarding-"));
	const log = join(root, "forwarded-args.json");
	const packageDir = join(root, "packages", "nested");

	writeFileSync(join(root, "package.json"), JSON.stringify({
		name: "run-script-forwarding-fixture-root",
		private: true,
		workspaces: ["packages/*"]
	}));
	mkdirSync(packageDir, { recursive: true });
	writeFileSync(join(packageDir, "package.json"), JSON.stringify({
		name: "@fixture/nested",
		version: "1.0.0",
		scripts: {
			test: "npm run test:ava",
			"test:ava": "node -e \"require('fs').writeFileSync(process.env.RUN_SCRIPT_FIXTURE_LOG, process.env.SCRAMJET_RUN_SCRIPT_COVERAGE || '')\""
		}
	}));

	t.teardown(() => rmSync(root, { force: true, recursive: true }));
	return { log, root };
}

test("run-script aggregates package failures by default and exits nonzero after all scripts", (t) => {
	const { log, root } = createWorkspace(t);
	const result = runWorkspace(root, log);

	t.is(result.status, 11);
	t.is(readFileSync(log, "utf8"), "first\nsecond\nthird\n");
});

for (const jobs of [[], ["-j", "2"]]) {
	test(`run-script overlaps package scripts ${jobs.length ? "with -j 2" : "by default"}`, (t) => {
		const root = mkdtempSync(join(tmpdir(), "transform-hub-run-script-parallel-"));
		t.teardown(() => rmSync(root, { force: true, recursive: true }));
		writeFileSync(join(root, "package.json"), JSON.stringify({ private: true, workspaces: ["packages/*"] }));
		for (const name of ["first", "second"]) {
			const dir = join(root, "packages", name);
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, "package.json"), JSON.stringify({
				name: `@fixture/${name}`,
				version: "1.0.0",
				scripts: { test: "node barrier.js" }
			}));
			writeFileSync(join(dir, "barrier.js"), `
const fs = require('fs');
const path = require('path');
const root = process.env.FIXTURE_ROOT;
fs.writeFileSync(path.join(root, '${name}.started'), '');
const deadline = Date.now() + 5000;
const timer = setInterval(() => {
    if (fs.existsSync(path.join(root, '${name === "first" ? "second" : "first"}.started'))) {
        clearInterval(timer);
    } else if (Date.now() > deadline) {
        clearInterval(timer);
        process.exitCode = 1;
    }
}, 20);
`);
		}
		const result = spawnSync(process.execPath, [runner, "--root", root, ...jobs, "test"], {
			env: { ...process.env, SCRAMJET_TEST_PROFILE: "", FIXTURE_ROOT: root }, encoding: "utf8", timeout: 15000
		});
		t.is(result.status, 0, result.stderr || result.stdout);
	});
}

test("run-script --fail-fast stops scheduling after the first package failure", (t) => {
	const { log, root } = createWorkspace(t);
	const result = runWorkspace(root, log, ["--fail-fast"]);

	t.true(result.status !== 0);
	t.is(readFileSync(log, "utf8"), "first\n");
});

test("run-script accepts SCRAMJET_RUN_SCRIPT_FAIL_FAST=1", (t) => {
	const { log, root } = createWorkspace(t);
	const result = runWorkspace(root, log, [], { SCRAMJET_RUN_SCRIPT_FAIL_FAST: "1" });

	t.true(result.status !== 0);
	t.is(readFileSync(log, "utf8"), "first\n");
});

test("phase-final overrides parallel jobs and lax preserves success after failures", (t) => {
	const { log, root } = createWorkspace(t);
	const result = spawnSync(process.execPath, [runner, "--root", root, "-j", "2", "--lax", "test"], {
		env: { ...process.env, SCRAMJET_TEST_PROFILE: "phase-final", RUN_SCRIPT_FIXTURE_LOG: log },
		encoding: "utf8"
	});
	t.is(result.status, 0, result.stderr || result.stdout);
	t.is(readFileSync(log, "utf8"), "first\nsecond\nthird\n");
});

test("run-script executes pre, main and post lifecycle scripts in order", (t) => {
	const root = mkdtempSync(join(tmpdir(), "transform-hub-run-script-lifecycle-"));
	const log = join(root, "events.log");
	const dir = join(root, "packages", "fixture");
	t.teardown(() => rmSync(root, { force: true, recursive: true }));
	writeFileSync(join(root, "package.json"), JSON.stringify({ private: true, workspaces: ["packages/*"] }));
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "package.json"), JSON.stringify({
		name: "fixture", version: "1.0.0",
		scripts: Object.fromEntries(["pretest", "test", "posttest"].map(event => [event,
			`node -e "require('fs').appendFileSync(process.env.RUN_SCRIPT_FIXTURE_LOG, '${event}\\n')"`
		]))
	}));
	const result = runWorkspace(root, log);
	t.is(result.status, 0, result.stderr || result.stdout);
	t.is(readFileSync(log, "utf8"), "pretest\ntest\nposttest\n");
});

test("run-script forwards coverage through nested package scripts", (t) => {
	const { log, root } = createForwardingWorkspace(t);
	const result = spawnSync(process.execPath, [runner, "--root", root, "-j", "1", "test", "--coverage"], {
		env: { ...process.env, RUN_SCRIPT_FIXTURE_LOG: log },
		encoding: "utf8"
	});

	t.is(result.status, 0, result.stderr || result.stdout);
	t.is(readFileSync(log, "utf8"), "1");
});

test("run-script preserves explicit separator arguments through nested package scripts", (t) => {
	const { log, root } = createForwardingWorkspace(t);
	const result = spawnSync(process.execPath, [runner, "--root", root, "-j", "1", "test", "--", "--coverage"], {
		env: { ...process.env, RUN_SCRIPT_FIXTURE_LOG: log },
		encoding: "utf8"
	});

	t.is(result.status, 0, result.stderr || result.stdout);
	t.is(readFileSync(log, "utf8"), "1");
});

test("run-script reserves coverage while leaving arbitrary script arguments untouched", (t) => {
	const root = mkdtempSync(join(tmpdir(), "transform-hub-run-script-coverage-"));
	const log = join(root, "coverage-bridge.json");
	const packageDir = join(root, "packages", "direct");

	writeFileSync(join(root, "package.json"), JSON.stringify({
		name: "run-script-coverage-fixture-root",
		private: true,
		workspaces: ["packages/*"]
	}));
	mkdirSync(packageDir, { recursive: true });
	writeFileSync(join(packageDir, "package.json"), JSON.stringify({
		name: "@fixture/direct",
		version: "1.0.0",
		scripts: {
			test: "node -e \"require('fs').writeFileSync(process.env.RUN_SCRIPT_FIXTURE_LOG, JSON.stringify({ args: process.argv.slice(1), coverage: process.env.SCRAMJET_RUN_SCRIPT_COVERAGE || '' }))\" --"
		}
	}));
	t.teardown(() => rmSync(root, { force: true, recursive: true }));

	const result = spawnSync(process.execPath, [runner, "--root", root, "-j", "1", "test", "--coverage", "--arbitrary-script-option"], {
		env: { ...process.env, RUN_SCRIPT_FIXTURE_LOG: log },
		encoding: "utf8"
	});

	t.is(result.status, 0, result.stderr || result.stdout);
	t.deepEqual(JSON.parse(readFileSync(log, "utf8")), { args: ["--arbitrary-script-option"], coverage: "1" });
});
