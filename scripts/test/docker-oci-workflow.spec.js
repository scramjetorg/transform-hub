"use strict";

const test = require("ava").default;
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { spawnSync } = require("node:child_process");

const root = resolve(__dirname, "../..");
const workflow = (name) => readFileSync(resolve(root, ".github/workflows", name), "utf8");
const pr = workflow("pr-validate.yml");
const oci = workflow("oci-publish.yml");
const job = pr.split("  oci-build:\n")[1].split("\n  bdd-core-node:")[0];
const admission = oci.split("        run: |\n")[1].split("\n      - ")[0].split("\n").map((line) => line.replace(/^          /, "")).join("\n");

test("PR builds and verifies the release-format bundle before the full local Bake matrix", (t) => {
    t.regex(job, /contents: read/);
    t.regex(job, /persist-credentials: false/);
    t.regex(job, /prepare:release --workspace @scramjet\/runner-python/);
    t.regex(job, /FLAT_PACKAGES=true MAKE_PUBLIC=true NO_INSTALL=true node scripts\/build-all\.js -w release --ts-config tsconfig\.build\.json/);
    t.true(job.indexOf("verify-bundle") < job.indexOf("docker buildx bake"));
    t.true(job.includes('docker buildx bake -f docker/docker-bake.hcl matrix --load --allow=fs.read="$CANDIDATE"'));
    t.regex(job, /for variant in debian debian-slim alpine/);
    t.regex(job, /for app in si multi-manager sth sth-iac/);
    t.true(job.includes("si) expected_ports='' ;;"));
    t.true(job.includes("multi-manager) expected_ports='2443/tcp' ;;"));
    t.true(job.includes("sth|sth-iac) expected_ports='2444/tcp' ;;"));
    t.true(job.includes(".Config.ExposedPorts"));
    t.true(job.includes('= "$expected_ports"'));
    t.notRegex(job, /id-token:|packages: write|docker (?:push|login)/);
});

test("protected OCI fixture rehearsal validates admission before trusted checkout", (t) => {
    t.regex(oci, /workflow_call:/);
    t.regex(oci, /workflow_dispatch:/);
    t.regex(oci, /environment: production/);
    t.regex(oci, /if: \$\{\{ github\.repository == 'scramjetorg\/transform-hub' && github\.ref == 'refs\/heads\/main' && github\.ref_protected \}\}/);
    t.true(oci.indexOf("Validate fixture-only admission") < oci.indexOf("actions/checkout@"));
    t.regex(oci, /ref: \$\{\{ github\.sha \}\}/);
    t.regex(oci, /persist-credentials: false/);
    t.notRegex(oci, /id-token:|packages: write|docker (?:push|login|build)|npm (?:ci|install|publish)/);
    const valid = { REPOSITORY: "scramjetorg/transform-hub", REF: "refs/heads/main", REF_PROTECTED: "true", MODE: "fixture", BUNDLE_CHECKSUM: `sha256:${"a".repeat(64)}`, CANDIDATE_HEAD: "b".repeat(40), CANDIDATE_TREE: "c".repeat(40) };
    const accepted = spawnSync("bash", ["-c", admission], { env: { ...process.env, ...valid }, encoding: "utf8" });
    t.is(accepted.status, 0, accepted.stderr);
    t.regex(accepted.stdout, /Simulation only.*not verified/);
    for (const change of [{ MODE: "candidate" }, { MODE: "recovery" }, { MODE: "stable" }, { MODE: "fixture --live" }, { REPOSITORY: "example/fork" }, { REF: "refs/heads/feature" }, { REF_PROTECTED: "false" }, { BUNDLE_CHECKSUM: "" }, { CANDIDATE_HEAD: "invalid" }, { CANDIDATE_TREE: "" }]) {
        const result = spawnSync("bash", ["-c", admission], { env: { ...process.env, ...valid, ...change }, encoding: "utf8" });
        t.is(result.status, 1, JSON.stringify(change));
        t.regex(result.stdout, /::error::/);
    }
});

test("fixture CLI rehearses interruption and recovery and rejects live options", (t) => {
    const script = resolve(root, "scripts/docker-oci-rehearse.js");
    const result = spawnSync(process.execPath, [script, "--fixture"], { encoding: "utf8" });
    t.is(result.status, 0, result.stderr);
    t.regex(result.stdout, /Simulation only: fixture interruption, recovery, matching resume and conflict refusal passed/);
    for (const args of [[], ["--live"], ["--fixture", "--live"], ["candidate"], ["--fixture=live"]]) {
        const refused = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
        t.is(refused.status, 1, JSON.stringify(args));
        t.regex(refused.stderr, /Simulation only/);
    }
});

test("OCI rehearsal workflow satisfies repository workflow policy", (t) => {
    const checker = require("../check-workflow-policy.js");
    t.deepEqual(checker.checkWorkflowSource(oci, "oci-publish.yml"), []);
});
