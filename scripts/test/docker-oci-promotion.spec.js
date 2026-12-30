"use strict";

const test = require("ava").default;
const { deriveDestinations, preflightPromotion, simulatePromotion } = require("../lib/docker-oci-promotion");

const repositories = ["build-packages", "multi-manager", "sth", "sth-iac", "si"];
const variants = ["debian", "debian-slim", "alpine"];
const digest = (n) => `sha256:${n.toString(16).padStart(64, "0")}`;
const candidate = () => ({ version: "2.3.4", objects: repositories.flatMap((repository, r) => variants.map((variant, v) => ({ repository, variant, digest: digest(r * 3 + v + 1) }))) });
const key = (repository, tag) => `${repository}:${tag}`;

function registry() {
    const tags = new Map();
    const calls = [];
    return {
        tags, calls,
        async readSource(repository, value) { calls.push(["source", repository, value]); return value; },
        async inspectTag(repository, tag) { calls.push(["inspect", repository, tag]); return tags.get(key(repository, tag)) ?? null; },
        async writeTag(repository, tag, value) { calls.push(["write", repository, tag, value]); tags.set(key(repository, tag), value); },
    };
}
const writes = (r) => r.calls.filter(([op]) => op === "write");

test("derives exact variant tags and Debian aliases", (t) => {
    const result = deriveDestinations(candidate());
    t.is(result.length, 20);
    t.deepEqual(result[0], { repository: "build-packages", tag: "2.3.4-debian", digest: digest(1) });
    t.deepEqual(result[15], { repository: "build-packages", tag: "2.3.4", digest: digest(1) });
    t.is(new Set(result.map(({ repository, tag }) => key(repository, tag))).size, 20);
});

test("rejects malformed candidate versions, matrices and digests", (t) => {
    for (const version of ["01.2.3", "v1.2.3", "1.2.3-rc.1", "1.2", 123]) {
        t.throws(() => deriveDestinations({ ...candidate(), version }));
    }
    for (const mutate of [
        (c) => c.objects.pop(),
        (c) => { c.objects[14] = c.objects[0]; },
        (c) => { c.objects[0].repository = "other"; },
        (c) => { c.objects[0].variant = "other"; },
        (c) => { c.objects[0].digest = `sha256:${"A".repeat(64)}`; },
        (c) => { c.objects[0].digest = "sha256:abc"; },
    ]) {
        const c = candidate(); mutate(c);
        t.throws(() => deriveDestinations(c));
    }
});

test("last missing source or conflicting alias refuses before any writes", async (t) => {
    const missing = registry();
    const read = missing.readSource;
    missing.readSource = async (repo, value) => { if (repo === "si" && value === digest(15)) throw new Error("missing"); return read(repo, value); };
    await t.throwsAsync(simulatePromotion(candidate(), missing), { message: "missing" });
    t.is(writes(missing).length, 0);
    const conflict = registry();
    conflict.tags.set(key("si", "2.3.4"), digest(99));
    await t.throwsAsync(simulatePromotion(candidate(), conflict), { message: /Destination mismatch/ });
    t.is(writes(conflict).length, 0);
    t.is(conflict.calls.filter(([op]) => op === "inspect").length, 20);
});

test("uncertain or incorrect reads fail closed", async (t) => {
    const r = registry();
    r.readSource = async () => digest(99);
    await t.throwsAsync(preflightPromotion(candidate(), r), { message: /Source mismatch/ });
    const uncertain = registry();
    uncertain.inspectTag = async () => { throw new Error("uncertain"); };
    await t.throwsAsync(simulatePromotion(candidate(), uncertain), { message: "uncertain" });
    t.is(writes(uncertain).length, 0);
    const invalid = registry();
    invalid.inspectTag = async () => undefined;
    await t.throwsAsync(simulatePromotion(candidate(), invalid), { message: /Destination mismatch/ });
});

test("interrupted promotion resumes, verifies variants before aliases, and completes with a no-op", async (t) => {
    const r = registry();
    const write = r.writeTag;
    r.writeTag = async (...args) => { if (writes(r).length === 7) throw new Error("interrupted"); return write(...args); };
    await t.throwsAsync(simulatePromotion(candidate(), r), { message: "interrupted" });
    t.is(writes(r).length, 7);
    r.writeTag = write;
    r.calls.length = 0;
    await simulatePromotion(candidate(), r);
    t.is(writes(r).length, 13);
    const firstAlias = r.calls.findIndex(([op, , tag]) => op === "write" && tag === "2.3.4");
    const lastVariantWrite = r.calls.reduce((last, [op, , tag], i) => op === "write" && tag !== "2.3.4" ? i : last, -1);
    const barrier = r.calls.slice(lastVariantWrite + 1, firstAlias).filter(([op]) => op === "inspect");
    t.is(barrier.length, 16); // 15 variant verifications and the alias recheck
    t.is(r.tags.size, 20);
    r.calls.length = 0;
    await simulatePromotion(candidate(), r);
    t.is(writes(r).length, 0);
    t.is(r.calls.slice(-20).filter(([op]) => op === "inspect").length, 20);
});

test("destination changed after preflight stops without overwriting it", async (t) => {
    const r = registry();
    const inspect = r.inspectTag;
    let count = 0;
    r.inspectTag = async (repository, tag) => {
        if (++count === 21) r.tags.set(key(repository, tag), digest(99));
        return inspect(repository, tag);
    };
    await t.throwsAsync(simulatePromotion(candidate(), r), { message: /Destination mismatch/ });
    t.is(writes(r).length, 0);
    t.is(r.tags.get(key("build-packages", "2.3.4-debian")), digest(99));
});

test("variant verification failure blocks all alias writes", async (t) => {
    const r = registry();
    const write = r.writeTag;
    r.writeTag = async (repository, tag, value) => {
        await write(repository, tag, value);
        if (tag === "2.3.4-alpine" && repository === "si") r.tags.delete(key("build-packages", "2.3.4-debian"));
    };
    await t.throwsAsync(simulatePromotion(candidate(), r), { message: /Destination absent/ });
    t.false(writes(r).some(([, , tag]) => tag === "2.3.4"));
});
