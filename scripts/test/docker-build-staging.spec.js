/**
 * Regression coverage for the root-owned Docker runner staging boundary.
 */

"use strict";

const test = require("ava").default;
const { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, unlinkSync, symlinkSync } = require("node:fs");
const { resolve, join } = require("node:path");
const { tmpdir } = require("node:os");
const { execFileSync } = require("node:child_process");
const { selectSnapshotInputs, createSnapshot, verifyCandidate, candidateEnvironment, parseArgs, bakePlan, runRunners, main } = require("../build-docker-apps.js");

const rootPackage = JSON.parse(readFileSync(resolve(__dirname, "..", "..", "package.json"), "utf8"));

function packageScripts(name) {
	return JSON.parse(readFileSync(resolve(__dirname, "..", "..", "packages", name, "package.json"), "utf8")).scripts;
}

test("root Docker build stages the shared runner closure before serial image build hooks", (t) => {
	const buildDocker = rootPackage.scripts["build:docker"];
	const stageRunner = rootPackage.scripts["build:docker:stage-runner"];

	t.is(buildDocker, "node scripts/build-docker-apps.js --with-runners");
	t.true(stageRunner.startsWith("rm -rf ./dist/docker-runner && "), "staging begins from an empty shared directory");
	t.true(stageRunner.includes("-d packages/runner -o ./dist/docker-runner/"));
	t.true(stageRunner.includes("cp -r packages/runner-python ./dist/docker-runner/runner-python"));
});

test("runner image lifecycle hooks retain standalone staging without racing root builds", (t) => {
	for (const packageName of ["runner", "runner-bun"]) {
		const prebuild = packageScripts(packageName)["prebuild:docker"];

		t.true(prebuild.includes("SCRAMJET_DOCKER_RUNNER_STAGED"), `${packageName} recognizes root staging`);
		t.true(prebuild.includes("scripts/build-all.js"), `${packageName} can stage its own standalone image build`);
	}

	t.true(packageScripts("runner")["prebuild:docker"].includes("cp -r packages/runner-python"));
});

function fixture(t) {
	const root = mkdtempSync(join(tmpdir(), "docker-snapshot-test-"));
	t.teardown(() => rmSync(root, { recursive: true, force: true }));
	const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
	const write = (name, value) => {
		const file = join(root, name);
		mkdirSync(resolve(file, ".."), { recursive: true });
		writeFileSync(file, value);
	};
	git("init", "-q");
	git("config", "user.name", "Snapshot test");
	git("config", "user.email", "snapshot@example.invalid");
	write("package.json", JSON.stringify({ scripts: { "build:docker": "old", test: "test" } }));
	write("packages/app/src/a.ts", "original\n");
	write("packages/app/src/deleted.ts", "deleted\n");
	write("packages/app/package.json", "{}\n");
	git("add", ".");
	git("commit", "-qm", "fixture");
	return { root, git, write };
}

test("dirty input selection captures final bytes, additions and deletions without changing index", (t) => {
	const { root, git, write } = fixture(t);
	write("packages/app/src/a.ts", "staged\n");
	git("add", "packages/app/src/a.ts");
	write("packages/app/src/a.ts", "final\n");
	write("packages/app/src/new.ts", "new\n");
	unlinkSync(join(root, "packages/app/src/deleted.ts"));
	const before = git("diff", "--cached", "--binary");
	const head = git("rev-parse", "HEAD");
	t.throws(() => selectSnapshotInputs(root), { message: /Changed build input/ });
	const result = selectSnapshotInputs(root, { allowDirty: true });
	t.deepEqual(result.map((x) => [x.name, x.data && x.data.toString()]), [
		["packages/app/src/a.ts", "final\n"],
		["packages/app/src/deleted.ts", null],
		["packages/app/src/new.ts", "new\n"]
	]);
	t.is(git("diff", "--cached", "--binary"), before);
	t.is(git("rev-parse", "HEAD"), head);
});

test("dirty input selection rejects controls, secrets, unsupported additions and symlinks", (t) => {
	const { root, write } = fixture(t);
	write("packages/app/package.json", '{"name":"changed"}');
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /build control/ });
	write("packages/app/package.json", "{}\n");
	write("packages/app/src/secret.key", "private");
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /Sensitive/ });
	unlinkSync(join(root, "packages/app/src/secret.key"));
	write("packages/app/other/new.ts", "new");
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /Unsupported new/ });
	unlinkSync(join(root, "packages/app/other/new.ts"));
	symlinkSync("/tmp", join(root, "packages/app/src/link.ts"));
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /Unsafe non-regular/ });
});

test("only caller script changes in owned manifests are ignored", (t) => {
	const { root, write, git } = fixture(t);
	write("package.json", JSON.stringify({ scripts: { "build:docker": "new", test: "test" } }));
	t.deepEqual(selectSnapshotInputs(root), []);
	write("package.json", JSON.stringify({ scripts: { "build:docker": "new", test: "changed" } }));
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /build control/ });
	git("add", "package.json");
	write("package.json", JSON.stringify({ scripts: { "build:docker": "new", test: "test" } }));
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /build control/ });
});

test("disposable snapshot binds final worktree content without changing the source index", (t) => {
	const { root, git, write } = fixture(t);
	write("packages/app/src/a.ts", "staged\n");
	git("add", "packages/app/src/a.ts");
	write("packages/app/src/a.ts", "final\n");
	write("packages/app/src/new.ts", "new\n");
	unlinkSync(join(root, "packages/app/src/deleted.ts"));
	const index = git("diff", "--cached", "--binary");
	const originalHead = git("rev-parse", "HEAD");
	const run = mkdtempSync(join(tmpdir(), "docker-snapshot-run-"));
	t.teardown(() => rmSync(run, { recursive: true, force: true }));
	const snapshot = createSnapshot(root, run, selectSnapshotInputs(root, { allowDirty: true }));
	const readGit = (...args) => execFileSync("git", args, { cwd: snapshot.snapshot, encoding: "utf8" }).trim();
	t.is(readGit("rev-parse", "HEAD"), snapshot.head);
	t.is(readGit("rev-parse", "HEAD^{tree}"), snapshot.tree);
	t.is(readGit("show", "HEAD:packages/app/src/a.ts"), "final");
	t.is(readGit("show", "HEAD:packages/app/src/new.ts"), "new");
	t.throws(() => readFileSync(join(snapshot.snapshot, "packages/app/src/deleted.ts")));
	t.is(git("diff", "--cached", "--binary"), index);
	t.is(git("rev-parse", "HEAD"), originalHead);
});

test("candidate verification requires official binding in clean mode and local identity in dirty mode", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "docker-candidate-test-"));
	t.teardown(() => rmSync(root, { recursive: true, force: true }));
	const identity = { version: "2.4.1-devel", head: "a".repeat(40), tree: "b".repeat(40) };
	const bundle = { repository: "local/dirty", source: { sha: identity.head }, identity: { source: { sha: identity.head } } };
	writeFileSync(join(root, "manifest.json"), JSON.stringify(bundle));
	let options;
	const release = { async verifyBundle(value) { options = value; } };
	await verifyCandidate(release, root, { ...identity, dirty: true });
	t.is(options.expectedCandidateHead, identity.head);
	t.is(options.expectedCandidateTree, identity.tree);
	t.is(options.expectedBranch, "release/2.4.1-devel");
	t.is(options.expectedRepository, undefined);
	await verifyCandidate(release, root, identity);
	t.is(options.expectedRepository, "scramjetorg/transform-hub");
	bundle.repository = "scramjetorg/transform-hub";
	writeFileSync(join(root, "manifest.json"), JSON.stringify(bundle));
	await t.throwsAsync(verifyCandidate(release, root, { ...identity, dirty: true }), { message: /Dirty candidate identity/ });
});

test("clean snapshot retains original commit and tree identity", (t) => {
	const { root, git } = fixture(t);
	const run = mkdtempSync(join(tmpdir(), "docker-clean-snapshot-"));
	t.teardown(() => rmSync(run, { recursive: true, force: true }));
	const snapshot = createSnapshot(root, run, [], { dirty: false });
	t.is(snapshot.head, git("rev-parse", "HEAD"));
	t.is(snapshot.tree, git("rev-parse", "HEAD^{tree}"));
	t.is(execFileSync("git", ["rev-parse", "HEAD"], { cwd: snapshot.snapshot, encoding: "utf8" }).trim(), snapshot.head);
});

test("CLI validates combinations before doing any work", (t) => {
	t.deepEqual(parseArgs([], {}), { target: "debian", dirty: false, runners: false });
	t.deepEqual(parseArgs(["--with-runners", "--allow-dirty"], {}), { target: "--with-runners", dirty: true, runners: true });
	t.throws(() => parseArgs(["--allow-dirty"], { CANDIDATE: "/candidate" }), { message: /cannot be used/ });
	t.throws(() => parseArgs([], { CANDIDATE: "" }), { message: /must not be empty/ });
	t.throws(() => parseArgs(["--allow-dirty"], { CANDIDATE: "" }), { message: /cannot be used/ });
	for (const variant of ["debian", "debian-slim", "alpine", "matrix"]) t.is(parseArgs([variant], {}).target, variant);
	t.throws(() => parseArgs(["sth", "multi-manager"], {}), { message: /argument/ });
});

test("Bake plans use canonical Debian targets and isolate every dirty output", (t) => {
	const base = { snapshot: "/snapshot", candidate: "/candidate", head: "a".repeat(40), version: "2.4.1-devel" };
	const clean = bakePlan({ ...base, target: "sth", dirty: false });
	t.true(clean.args.includes("sth-debian"));
	t.true(clean.args.includes("--load"));
	t.true(clean.args.includes("--allow=fs.read=/candidate"));
	t.deepEqual(clean.aliases, [["scramjet-sth:debian", `scramjetorg/sth:${base.head}`], ["scramjet-sth:debian", "scramjetorg/sth:dev"]]);
	const dirty = bakePlan({ ...base, target: "debian", dirty: true, nonce: "1234abcd" });
	t.deepEqual(dirty.aliases, []);
	const overrides = dirty.args.filter((item) => item.includes(".tags="));
	t.is(overrides.length, 5);
	t.true(overrides.every((item) => item.includes(`=localhost/scramjet-local/`) && item.endsWith(`${base.head}-1234abcd`)));
	t.false(dirty.args.includes("--push"));
	const matrix = bakePlan({ ...base, target: "matrix", dirty: true, nonce: "1234abcd" });
	t.is(matrix.args.filter((item) => item.includes(".tags=")).length, 15);
	t.true(matrix.args.includes(`sth-alpine.tags=localhost/scramjet-local/sth:alpine-${base.head}-1234abcd`));
	t.deepEqual(matrix.aliases, []);
	t.is(bakePlan({ ...base, target: "debian-slim", dirty: false }).aliases.length, 0);
	t.is(bakePlan({ ...base, target: "matrix", dirty: false }).aliases.length, 3);
});

test("candidate subprocess environment is rooted in the private snapshot", (t) => {
	const original = { WORKSPACE_ROOT: "/other", OUT_DIR: "/other/dist", TMPDIR: "/other/tmp", NO_BUILD: "1", NO_COPY_DIST: "1", NO_WORKSPACE: "1", NO_INSTALL: "1", LOCAL_PACKAGES: "1", LOCAL_COPY: "1", FLAT_PACKAGES: "1", MAKE_PUBLIC: "1", PATH: "/bin" };
	const env = candidateEnvironment(original, "/private/snapshot", "/private/run");
	t.is(env.WORKSPACE_ROOT, "/private/snapshot");
	t.is(env.OUT_DIR, "/private/snapshot/dist");
	t.is(env.TMPDIR, "/private/run/tmp");
	for (const key of ["NO_BUILD", "NO_COPY_DIST", "NO_WORKSPACE", "NO_INSTALL", "LOCAL_PACKAGES", "LOCAL_COPY", "FLAT_PACKAGES", "MAKE_PUBLIC"]) t.false(key in env);
	t.is(env.PATH, "/bin");
	t.is(original.WORKSPACE_ROOT, "/other");
});

test("runner dispatch preserves staging and aggregates errors in original order", (t) => {
	const calls = [];
	const env = { SCRAMJET_DOCKER_RUNNER_STAGED: "1" };
	const execute = (command, args, options) => {
		calls.push({ command, args, options });
		if (args.includes("@scramjet/pre-runner")) throw new Error("fixture failure");
	};
	t.is(runRunners("/repo", env, execute).length, 1);
	t.deepEqual(calls.map(({ args }) => args[args.indexOf("-s") + 1]), ["@scramjet/pre-runner", "@scramjet/runner", "@scramjet/runner-bun"]);
	t.true(calls.every(({ args, options }) => !args.includes("--allow-dirty") && options.env === env && options.env.SCRAMJET_DOCKER_RUNNER_STAGED === "1"));
	calls.length = 0;
	t.is(runRunners("/repo", { ...env, SCRAMJET_RUN_SCRIPT_FAIL_FAST: "1" }, execute).length, 1);
	t.is(calls.length, 1);
});

test("CLI uses archived graph and verified explicit candidate without publishing", async (t) => {
	const { root, git, write } = fixture(t);
	write("scripts/release-main.js", "exports.verifyBundle = async () => { if (process.env.WORKSPACE_ROOT !== require('path').resolve(__dirname, '..') || process.env.LOCAL_COPY || !process.env.TMPDIR.includes('docker-apps-')) throw new Error('unsafe verifier env'); };\n");
	git("add", ".");
	git("commit", "-qm", "release fixture");
	const candidate = mkdtempSync(join(tmpdir(), "docker-explicit-candidate-"));
	const temp = mkdtempSync(join(tmpdir(), "docker-cli-test-"));
	t.teardown(() => { rmSync(candidate, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
	writeFileSync(join(candidate, "manifest.json"), "{}");
	const calls = [];
	await main(["sth"], { CANDIDATE: candidate, SCRAMJET_DOCKER_TMPDIR: temp, WORKSPACE_ROOT: "/wrong", LOCAL_COPY: "1" }, {
		root, execute: (command, args, options) => calls.push({ command, args, options })
	});
	t.is(calls[0].args[0], "packages/runner-python/scripts/assert-pack-artifact.js");
	t.not(calls[0].options.env.WORKSPACE_ROOT, "/wrong");
	t.is(calls[0].options.env.LOCAL_COPY, undefined);
	t.is(calls[1].command, "docker");
	t.true(calls[1].args.includes("sth-debian"));
	t.not(calls[1].options.cwd, root);
	t.is(calls[1].options.env.CANDIDATE, candidate);
	t.deepEqual(calls.slice(2).map(({ args }) => args[0]), ["tag", "tag"]);
	t.true(calls.every(({ args }) => !args.includes("--push")));
});

test("CLI aggregates app and runner failures and cleans only its run directory", async (t) => {
	const { root, git, write } = fixture(t);
	write("scripts/release-main.js", "exports.verifyBundle = async () => {};\n");
	git("add", ".");
	git("commit", "-qm", "release fixture");
	const candidate = mkdtempSync(join(tmpdir(), "docker-explicit-candidate-"));
	const temp = mkdtempSync(join(tmpdir(), "docker-cli-test-"));
	t.teardown(() => { rmSync(candidate, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
	writeFileSync(join(candidate, "manifest.json"), "{}");
	writeFileSync(join(temp, "unrelated"), "preserve");
	const calls = [];
	const env = { CANDIDATE: candidate, SCRAMJET_DOCKER_TMPDIR: temp, SCRAMJET_DOCKER_RUNNER_STAGED: "1" };
	await t.throwsAsync(main(["--with-runners"], env, { root, execute(command, args) {
		calls.push({ command, args });
		if (command === "docker" || args.includes("@scramjet/runner")) throw new Error("fixture failure");
	} }), { message: /@scramjet\/runner/ });
	t.deepEqual(calls.filter(({ args }) => args.includes("-s")).map(({ args }) => args[args.indexOf("-s") + 1]), ["@scramjet/pre-runner", "@scramjet/runner", "@scramjet/runner-bun"]);
	t.deepEqual(readdirSync(temp), ["unrelated"]);
});

test("an invalid explicit candidate fails without rebuilding or invoking Docker", async (t) => {
	const { root, git, write } = fixture(t);
	write("scripts/release-main.js", "exports.verifyBundle = async () => { throw new Error('invalid candidate'); };\n");
	git("add", ".");
	git("commit", "-qm", "release fixture");
	const candidate = mkdtempSync(join(tmpdir(), "docker-explicit-candidate-"));
	const temp = mkdtempSync(join(tmpdir(), "docker-cli-test-"));
	t.teardown(() => { rmSync(candidate, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
	writeFileSync(join(candidate, "manifest.json"), "{}");
	const calls = [];
	await t.throwsAsync(main(["sth"], { CANDIDATE: candidate, SCRAMJET_DOCKER_TMPDIR: temp }, {
		root, execute: (...args) => calls.push(args)
	}), { message: /invalid candidate/ });
	t.deepEqual(calls, []);
	t.deepEqual(readdirSync(temp), []);
});

test("combined clean stages once, builds MultiManager, runs runners, then builds remaining outputs", async (t) => {
	const { root, git, write } = fixture(t);
	write("scripts/release-main.js", "exports.verifyBundle = async () => {};\n");
	git("add", "."); git("commit", "-qm", "release fixture");
	const candidate = mkdtempSync(join(tmpdir(), "docker-candidate-"));
	const temp = mkdtempSync(join(tmpdir(), "docker-cli-"));
	t.teardown(() => { rmSync(candidate, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
	writeFileSync(join(candidate, "manifest.json"), "{}");
	const calls = [];
	const env = { CANDIDATE: candidate, SCRAMJET_DOCKER_TMPDIR: temp, WORKSPACE_ROOT: "/original", OUT_DIR: "/original", LOCAL_COPY: "1", NO_BUILD: "1" };
	await main(["--with-runners"], env, {
		root, execute: (command, args, options) => calls.push({ command, args, options })
	});
	const builds = calls.filter(({ args }) => args.includes("bake"));
	t.is(builds.length, 2);
	t.true(builds[0].args.includes("multi-manager-debian"));
	t.false(builds[1].args.includes("multi-manager-debian"));
	t.true(builds[1].args.includes("sth-debian"));
	const stage = calls.find(({ args }) => args.includes("build:docker:stage-runner"));
	t.truthy(stage);
	t.is(stage.options.env, env);
	const runners = calls.filter(({ args }) => args.includes("-s"));
	t.deepEqual(runners.map(({ args }) => args[args.indexOf("-s") + 1]), ["@scramjet/pre-runner", "@scramjet/runner", "@scramjet/runner-bun"]);
	t.true(calls.indexOf(stage) < calls.indexOf(builds[0]));
	t.true(calls.indexOf(builds[0]) < calls.indexOf(runners[0]));
	t.true(runners.every(({ options }) => options.env.LOCAL_COPY === "1" && options.env.NO_BUILD === "1" && options.env.SCRAMJET_DOCKER_RUNNER_STAGED === "1"));
	t.true(calls.indexOf(runners[2]) < calls.indexOf(builds[1]));
});

test("combined fail-fast skips later runners and STH after a runner fails", async (t) => {
	const { root, git, write } = fixture(t);
	write("scripts/release-main.js", "exports.verifyBundle = async () => {};\n");
	git("add", "."); git("commit", "-qm", "release fixture");
	const candidate = mkdtempSync(join(tmpdir(), "docker-candidate-"));
	const temp = mkdtempSync(join(tmpdir(), "docker-cli-"));
	t.teardown(() => { rmSync(candidate, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
	writeFileSync(join(candidate, "manifest.json"), "{}");
	const calls = [];
	await t.throwsAsync(main(["--with-runners"], { CANDIDATE: candidate, SCRAMJET_DOCKER_TMPDIR: temp, SCRAMJET_RUN_SCRIPT_FAIL_FAST: "1" }, {
		root, execute(command, args) { calls.push({ command, args }); if (args.includes("@scramjet/pre-runner")) throw new Error("runner failed"); }
	}), { message: /pre-runner/ });
	t.is(calls.filter(({ args }) => args.includes("bake")).length, 1);
	t.is(calls.filter(({ args }) => args.includes("-s")).length, 1);
});

test("combined fail-fast skips runner hooks after MultiManager fails", async (t) => {
	const { root, git, write } = fixture(t);
	write("scripts/release-main.js", "exports.verifyBundle = async () => {};\n");
	git("add", "."); git("commit", "-qm", "release fixture");
	const candidate = mkdtempSync(join(tmpdir(), "docker-candidate-"));
	const temp = mkdtempSync(join(tmpdir(), "docker-cli-"));
	t.teardown(() => { rmSync(candidate, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
	writeFileSync(join(candidate, "manifest.json"), "{}");
	const calls = [];
	await t.throwsAsync(main(["--with-runners"], { CANDIDATE: candidate, SCRAMJET_DOCKER_TMPDIR: temp, SCRAMJET_RUN_SCRIPT_FAIL_FAST: "1" }, {
		root, execute(command, args) { calls.push({ command, args }); if (args.includes("multi-manager-debian")) throw new Error("multi failed"); }
	}), { message: /multi-manager/ });
	t.is(calls.filter(({ args }) => args.includes("build:docker:stage-runner")).length, 1);
	t.false(calls.some(({ args }) => args.includes("-s") || args.includes("sth-debian")));
});

test("combined dirty invocation never stages or builds runner images", async (t) => {
	const { root } = fixture(t);
	const temp = mkdtempSync(join(tmpdir(), "docker-cli-"));
	t.teardown(() => rmSync(temp, { recursive: true, force: true }));
	const calls = [];
	await main(["--with-runners", "--allow-dirty"], { SCRAMJET_DOCKER_TMPDIR: temp }, {
		root, createCandidate: async () => ({ bundleDir: join(temp, "candidate") }),
		execute: (command, args) => calls.push({ command, args })
	});
	t.is(calls.length, 1);
	t.is(calls[0].command, "docker");
	t.true(calls[0].args.includes("debian"));
	t.is(calls[0].args.filter((arg) => arg.includes(".tags=localhost/scramjet-local/")).length, 5);
});

test("retired image-bump helper is not a Docker build input", (t) => {
	const { root, write } = fixture(t);
	write("scripts/bump_docker_images.sh", "changed\n");
	t.deepEqual(selectSnapshotInputs(root), []);
});

test("tracked Hub runtime config requires dirty opt-in and cannot be deleted or symlinked", (t) => {
	const { root, git, write } = fixture(t);
	write("docker/sth/sth.yaml", "original\n");
	write("docker/sth/Dockerfile", "original recipe\n");
	git("add", "."); git("commit", "-qm", "tracked config");
	write("docker/sth/sth.yaml", "edited\n");
	t.throws(() => selectSnapshotInputs(root), { message: /Changed build input: docker\/sth\/sth.yaml/ });
	t.is(selectSnapshotInputs(root, { allowDirty: true })[0].data.toString(), "edited\n");
	unlinkSync(join(root, "docker/sth/sth.yaml"));
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /must remain a regular file/ });
	symlinkSync("/tmp", join(root, "docker/sth/sth.yaml"));
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /Unsafe non-regular/ });
	unlinkSync(join(root, "docker/sth/sth.yaml"));
	write("docker/sth/sth.yaml", "original\n");
	write("docker/sth/Dockerfile", "changed recipe\n");
	t.throws(() => selectSnapshotInputs(root, { allowDirty: true }), { message: /build control/ });
});

test("dirty runtime config uses captured bytes for identity and committed-recipe Bake context", async (t) => {
	const { root, git, write } = fixture(t);
	write("docker/sth/sth.yaml", "original\n");
	write("docker/sth/Dockerfile", "committed recipe\n");
	git("add", "."); git("commit", "-qm", "tracked config");
	write("docker/sth/sth.yaml", "staged\n");
	git("add", "docker/sth/sth.yaml");
	write("docker/sth/sth.yaml", "captured\n");
	const index = git("diff", "--cached", "--binary");
	const temp = mkdtempSync(join(tmpdir(), "docker-runtime-config-"));
	t.teardown(() => rmSync(temp, { recursive: true, force: true }));
	let contextChecked = false;
	await main(["sth", "--allow-dirty"], { SCRAMJET_DOCKER_TMPDIR: temp }, {
		root,
		createCandidate: async (_root, _runDir, identity) => {
			t.is(execFileSync("git", ["show", "HEAD:docker/sth/sth.yaml"], { cwd: identity.snapshot, encoding: "utf8" }), "captured\n");
			write("docker/sth/sth.yaml", "later worktree change\n");
			return { bundleDir: join(temp, "candidate") };
		},
		execute: (command, args, options) => {
			if (command !== "docker" || !args.includes("bake")) return;
			t.is(readFileSync(join(options.cwd, "docker/sth/sth.yaml"), "utf8"), "captured\n");
			t.is(readFileSync(join(options.cwd, "docker/sth/Dockerfile"), "utf8"), "committed recipe\n");
			contextChecked = true;
		}
	});
	t.true(contextChecked);
	t.is(git("diff", "--cached", "--binary"), index);
});

test("failed runner staging prevents every image hook regardless of fail-fast", async (t) => {
	for (const failFast of ["0", "1"]) {
		const { root, git, write } = fixture(t);
		write("scripts/release-main.js", "exports.verifyBundle = async () => {};\n");
		git("add", "."); git("commit", "-qm", "release fixture");
		const candidate = mkdtempSync(join(tmpdir(), "docker-candidate-"));
		const temp = mkdtempSync(join(tmpdir(), "docker-cli-"));
		t.teardown(() => { rmSync(candidate, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
		writeFileSync(join(candidate, "manifest.json"), "{}");
		const calls = [];
		const env = { CANDIDATE: candidate, SCRAMJET_DOCKER_TMPDIR: temp, SCRAMJET_RUN_SCRIPT_FAIL_FAST: failFast, LOCAL_COPY: "original" };
		await t.throwsAsync(main(["--with-runners"], env, {
			root, execute(command, args, options) {
				calls.push({ command, args, options });
				if (args.includes("build:docker:stage-runner")) throw new Error("staging failure");
			}
		}), { message: /runner staging/ });
		const stage = calls.find(({ args }) => args.includes("build:docker:stage-runner"));
		t.is(stage.options.env, env);
		t.false(calls.some(({ command, args }) => command === "docker" || args.includes("-s")));
	}
});
