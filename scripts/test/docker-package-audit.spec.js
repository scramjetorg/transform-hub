"use strict";

const test = require("ava").default;
const { auditDockerPackageLock } = require("../lib/docker-package-audit.js");

const candidates = new Map([
    ["@scramjet/app", { version: "1.0.0", filename: "app.tgz", integrity: "sha512-app" }],
    ["@scramjet/lib", { version: "2.0.0", filename: "lib.tgz", integrity: "sha512-lib" }]
]);
const workspaces = new Set(["@scramjet/app", "@scramjet/lib", "@scramjet/missing"]);
const app = () => ({ version: "1.0.0", resolved: "file:tarballs/app.tgz", integrity: "sha512-app" });
const lib = () => ({ version: "2.0.0", resolved: "file:tarballs/lib.tgz", integrity: "sha512-lib" });
const fixture = () => ({ lockfileVersion: 3, packages: {
    "": { dependencies: { "@scramjet/app": "file:tarballs/app.tgz" } },
    "node_modules/@scramjet/app": { ...app(), dependencies: { third: "1" }, optionalDependencies: { alias: "npm:@scramjet/lib@^2" } },
    "node_modules/third": { version: "1.0.0", dependencies: { "@scramjet/lib": "^2" } },
    "node_modules/third/node_modules/@scramjet/lib": lib(),
    "node_modules/alias": { ...lib(), name: "@scramjet/lib" }
} });

test("audits nested and aliased candidates without adding unrelated packages", (t) => {
    t.deepEqual(auditDockerPackageLock(fixture(), candidates, workspaces), [
        { name: "@scramjet/app", location: "node_modules/@scramjet/app", filename: "app.tgz" },
        { name: "@scramjet/lib", location: "node_modules/third/node_modules/@scramjet/lib", filename: "lib.tgz" },
        { name: "@scramjet/lib", location: "node_modules/alias", filename: "lib.tgz" }
    ]);
});

test("audits unreachable entries but excludes them from reachable results", (t) => {
    const lock = fixture();
    lock.packages["node_modules/unused"] = { ...lib(), name: "@scramjet/lib" };
    t.is(auditDockerPackageLock(lock, candidates, workspaces).length, 3);
    lock.packages["node_modules/unused"].integrity = "sha512-wrong";
    t.throws(() => auditDockerPackageLock(lock, candidates, workspaces), { message: /Candidate lock mismatch/ });
});

for (const [label, change, message] of [
    ["registry fallback", (l) => { l.packages["node_modules/alias"].resolved = "https://registry.example/lib.tgz"; }, /Candidate lock mismatch/],
    ["wrong version", (l) => { l.packages["node_modules/alias"].version = "3.0.0"; }, /Candidate lock mismatch/],
    ["wrong SRI", (l) => { l.packages["node_modules/alias"].integrity = "sha512-wrong"; }, /Candidate lock mismatch/],
    ["absolute tarball", (l) => { l.packages["node_modules/alias"].resolved = "file:/tarballs/lib.tgz"; }, /Candidate lock mismatch/],
    ["link", (l) => { l.packages["node_modules/third"].link = true; }, /Link or development/],
    ["dev entry", (l) => { l.packages["node_modules/third"].dev = true; }, /Link or development/],
    ["missing candidate", (l) => { l.packages["node_modules/@scramjet/missing"] = { version: "1.0.0", resolved: "https://registry.example/missing" }; }, /First-party fallback/],
    ["alias identity mismatch", (l) => { l.packages["node_modules/alias"].name = "third"; }, /Alias identity mismatch/],
    ["package identity mismatch", (l) => { l.packages["node_modules/@scramjet/app"] = { ...lib(), name: "@scramjet/lib" }; }, /Package identity mismatch/],
    ["missing first-party dependency", (l) => { delete l.packages["node_modules/third/node_modules/@scramjet/lib"]; }, /Missing first-party dependency/]
]) test(`rejects ${label}`, (t) => {
    const lock = fixture(); change(lock);
    t.throws(() => auditDockerPackageLock(lock, candidates, workspaces), { message });
});

test("allows absent optional and peer dependencies", (t) => {
    const lock = fixture();
    delete lock.packages["node_modules/alias"];
    lock.packages["node_modules/@scramjet/app"].peerDependencies = { "@scramjet/missing": "^1" };
    t.is(auditDockerPackageLock(lock, candidates, workspaces).length, 2);
});

test("rejects unsafe candidate filenames and invalid lock versions", (t) => {
    const bad = new Map(candidates);
    bad.set("@scramjet/app", { ...candidates.get("@scramjet/app"), filename: "../app.tgz" });
    t.throws(() => auditDockerPackageLock(fixture(), bad, workspaces), { message: /Invalid candidate filename/ });
    t.throws(() => auditDockerPackageLock({ ...fixture(), lockfileVersion: 2 }, candidates, workspaces), { message: /v3 lockfile/ });
});

test("accepts only the exact approved public OFCA lock entry", (t) => {
    const approved = { version: "0.2.0", resolved: "https://registry.npmjs.org/@scramjet/ofca/-/ofca-0.2.0.tgz", integrity: "sha512-approved" };
    const lock = fixture();
    lock.packages["node_modules/@scramjet/app"].dependencies["@scramjet/ofca"] = "^0.2.0";
    lock.packages["node_modules/@scramjet/ofca"] = { ...approved };
    t.is(auditDockerPackageLock(lock, candidates, workspaces, approved).length, 3);
    for (const [field, value] of [["version", "0.2.1"], ["resolved", "https://example.test/ofca.tgz"], ["integrity", "sha512-wrong"], ["name", "spoof"]]) {
        const bad = structuredClone(lock); bad.packages["node_modules/@scramjet/ofca"][field] = value;
        t.throws(() => auditDockerPackageLock(bad, candidates, workspaces, approved), { message: /OFCA lock mismatch/ });
    }
    const alias = structuredClone(lock);
    delete alias.packages["node_modules/@scramjet/ofca"];
    delete alias.packages["node_modules/@scramjet/app"].dependencies["@scramjet/ofca"];
    alias.packages["node_modules/@scramjet/app"].dependencies.spoof = "npm:@scramjet/ofca@^0.2";
    alias.packages["node_modules/spoof"] = { ...approved, name: "@scramjet/ofca" };
    t.throws(() => auditDockerPackageLock(alias, candidates, workspaces, approved), { message: /OFCA lock mismatch/ });
    t.throws(() => auditDockerPackageLock(lock, candidates, workspaces), { message: /OFCA lock mismatch/ });
    const unknown = fixture(); unknown.packages["node_modules/@scramjet/unknown"] = { version: "1.0.0" };
    t.throws(() => auditDockerPackageLock(unknown, candidates, workspaces, approved), { message: /First-party fallback/ });
});
