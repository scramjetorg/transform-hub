"use strict";
const test = require("ava").default;
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { checkWorkflowSource } = require("../check-workflow-policy.js");

test("PR workflow is read-only, branch-keyed, cancellable, and has no release publication path", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/pr-validate.yml"), "utf8");
    t.deepEqual(checkWorkflowSource(source, ".github/workflows/pr-validate.yml"), []);
    t.true(source.includes("group: pr-validation-${{ github.event_name == 'pull_request' && github.event.pull_request.head.ref || github.ref_name }}"));
    t.true(source.includes("github.event.pull_request.head.ref || github.ref_name"));
    t.true(source.includes("cancel-in-progress: true"));
    t.true(source.includes("Verify devel PR is up to date"));
    t.true(source.includes("Verify release PR admission"));
    t.true(source.includes("release-check-report.js pr"));
    t.true(source.includes("devel is frozen by $count trusted open release PR(s)"));
    t.true(source.includes("devel release-freeze status unavailable because the GitHub PR query failed"));
    t.false(source.includes("merge-base --is-ancestor origin/main HEAD"));
    t.true(source.includes("merge-base --is-ancestor origin/devel HEAD"));
    t.true(source.includes("Preliminary CI diagnostics"));
    t.true(source.includes("BDD"));
    t.false(source.includes("release-prerelease"));
    t.false(source.includes("docker/build-push-action"));
    t.false(source.includes("docker push"));
    t.false(source.includes("npm publish"));
    t.false(source.includes("id-token: write"));
    t.false(source.includes("packages: write"));
});

test("devel freeze query counts only canonical release PRs without unsupported gh flags", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/pr-validate.yml"), "utf8");
    const freezeCheck = source.slice(source.indexOf("Reject devel changes"), source.indexOf("\n\n  validation:"));

    t.true(freezeCheck.includes('select(.headRefName | startswith(\\"release/\\"))'));
    t.true(freezeCheck.includes('select(.headRepository.fullName == \\"$GITHUB_REPOSITORY\\")'));
    t.false(freezeCheck.includes("--arg"));
});

test("validation performs dependency-free admission before setup and alignment after setup", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/pr-validate.yml"), "utf8");
    const validation = source.slice(source.indexOf("  validation:\n"), source.indexOf("\n\n  bdd-core-node:"));
    const preliminary = validation.indexOf("name: Preliminary CI diagnostics");
    const releaseAdmission = validation.indexOf("name: Verify release PR admission");
    const workspaceSetup = validation.indexOf("uses: ./.github/actions/setup-workspace");
    const releaseAlignment = validation.indexOf("name: Verify release PR alignment");
    const releaseAlignCheck = validation.indexOf("npm run release:align:check");
    const lockfile = validation.indexOf("name: Lockfile");
    const admission = validation.slice(releaseAdmission, workspaceSetup);

    t.true(preliminary >= 0);
    t.true(releaseAdmission > preliminary);
    t.true(workspaceSetup > releaseAdmission);
    t.true(releaseAlignment > workspaceSetup);
    t.true(releaseAlignCheck > releaseAlignment);
    t.true(releaseAlignment < lockfile);
    t.false(admission.includes("merge-base --is-ancestor origin/main HEAD"));
    t.false(admission.includes("merge-base --is-ancestor origin/devel HEAD"));
    t.false(admission.includes("release:align:check"));
    t.true(validation.includes('version="$(node -p "require(\'./package.json\').version")"'));
});

test("integration BDD jobs depend on full validation and use isolated restore-only workspaces", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/pr-validate.yml"), "utf8");
    const jobs = {
        "bdd-core-node": ["npm run test:bdd-ci-node"],
        "bdd-core-services": ["npm run test:bdd-ci-python", "npm run test:bdd-ci-api-node", "npm run test:bdd-ci-verser2"],
        "bdd-extended-hub-topic": ["npm run test:bdd-ci-hub", "BDD_DOCKER_MEMORY=2g npm run test:bdd-ci-api-topic"],
        "bdd-extended-runtime": ["BDD_DOCKER_MEMORY=2g BDD_INCLUDE_LONG_RUNNING=1 RUNTIME_ADAPTER=process npm run test:bdd-ci-node", "npm run test:unified-py", "npm run test:unified-js"],
    };
    for (const [name, commands] of Object.entries(jobs)) {
        const start = source.indexOf(`  ${name}:\n`);
        const next = source.slice(start + 1).search(/\n {2}[a-z][\w-]*:\n/);
        const block = source.slice(start, next < 0 ? undefined : start + 1 + next);
        t.true(start >= 0, `${name} exists`);
        t.true(block.includes("needs: [validation]"));
        t.true(block.includes("if: ${{ always() && needs.validation.result == 'success' && !("));
        t.true(block.includes("permissions:\n      contents: read"));
        t.true(block.includes("timeout-minutes: 60"));
        t.true(block.includes("cache-mode: restore-only"));
        t.true(block.includes("run: npm run build:packages"));
        for (const command of commands) t.true(block.includes(command), `${name} runs ${command}`);
        t.false(block.includes("concurrency:"));
    }
});

test("canonical trusted release PRs defer only the four workspace-rebuilding BDD jobs", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/pr-validate.yml"), "utf8");
    const releaseGuard = "github.event_name == 'pull_request' && github.event.pull_request.base.ref == 'main' && startsWith(github.event.pull_request.head.ref, 'release/') && github.event.pull_request.head.repo.full_name == github.repository";
    t.is(source.split(`&& !(${releaseGuard})`).length - 1, 4);
    t.true(source.includes("needs: [validation]"));
    t.true(source.includes("npm run test:packages:ci"));
    t.true(source.includes("npm run build:packages"));
});

test("release candidate emits dependency-free diagnostics before setup and release-app token minting", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/release-candidate.yml"), "utf8");
    const checkout = source.indexOf("ref: ${{ github.event.pull_request.head.sha }}");
    const diagnostics = source.indexOf("name: Preliminary release candidate diagnostics");
    const setup = source.indexOf("uses: ./.github/actions/setup-workspace");
    const token = source.indexOf("name: Mint release app token");

    t.true(checkout >= 0 && checkout < diagnostics);
    t.true(diagnostics < setup && setup < token);
    t.true(source.includes("run: node scripts/lib/release-check-report.js candidate"));
    t.true(source.includes("RELEASE_HEAD_SHA: ${{ github.event.pull_request.head.sha }}"));
});

test("package tests and builds provision the pinned Bun runtime first", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/pr-validate.yml"), "utf8");
    const bun = "oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6";
    t.is((source.match(new RegExp(bun, "g")) || []).length, 1);
    t.true(source.includes('bun-version: "1.4.2"'));
    t.true(source.indexOf(bun) < source.indexOf("npm run test:packages:ci"));
    t.true(source.indexOf(bun) < source.indexOf("npm run build:packages"));
});

test("CI and Bun images use the supported minimum runtime", (t) => {
    const root = resolve(__dirname, "../..");
    const read = (file) => readFileSync(resolve(root, file), "utf8");
    t.true(read(".github/workflows/release-candidate.yml").includes('bun-version: "1.4.2"'));
    t.regex(read("packages/runner-bun/Dockerfile"), /^FROM oven\/bun:1\.4\.2-slim AS target$/m);
    t.regex(read("docker/Dockerfile.bdd-bun"), /^ARG BUN_VERSION=1\.4\.2$/m);
    t.true(read("docker/Dockerfile.bdd-bun").includes('bash -s "bun-v${BUN_VERSION}"'));
});

test("license validation routes by validation target", (t) => {
    const source = readFileSync(resolve(__dirname, "../../.github/workflows/pr-validate.yml"), "utf8");
    const develTarget = "(github.event_name == 'pull_request' && github.event.pull_request.base.ref == 'devel') || (github.event_name == 'merge_group' && github.event.merge_group.base_ref == 'devel')";
    const developmentCondition = "if: ${{ " + develTarget + " }}";
    const stableCondition = "if: ${{ !(" + develTarget + ") }}";
    const developmentCommand = `run: node scripts/release-align.js check-development --development-version="$(node -p "require('./package.json').version")"`;

    t.true(source.includes("name: Development alignment and license validation\n        " + developmentCondition + "\n        " + developmentCommand));
    t.true(source.includes("name: Stable license validation\n        " + stableCondition + "\n        run: npm run check:licenses"));
    t.true(source.includes("github.event.merge_group.base_ref == 'devel'"));
});
