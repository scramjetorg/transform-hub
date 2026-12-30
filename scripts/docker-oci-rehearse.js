"use strict";

const assert = require("node:assert/strict");
const { deriveDestinations, simulatePromotion } = require("./lib/docker-oci-promotion");

async function rehearse() {
    const repositories = ["build-packages", "multi-manager", "sth", "sth-iac", "si"];
    const variants = ["debian", "debian-slim", "alpine"];
    const digest = (number) => `sha256:${number.toString(16).padStart(64, "0")}`;
    const candidate = {
        version: "1.2.3",
        objects: repositories.flatMap((repository, r) => variants.map((variant, v) => ({
            repository, variant, digest: digest(r * variants.length + v + 1),
        }))),
    };
    const sources = new Set(candidate.objects.map(({ repository, digest: value }) => `${repository}@${value}`));
    const tags = new Map();
    const key = (repository, tag) => `${repository}:${tag}`;
    let writes = 0;
    let interrupt = true;
    const fixture = {
        async readSource(repository, value) {
            if (!sources.has(`${repository}@${value}`)) throw new Error("fixture source missing");
            return value;
        },
        async inspectTag(repository, tag) { return tags.get(key(repository, tag)) ?? null; },
        async writeTag(repository, tag, value) {
            if (interrupt && writes === 7) throw new Error("fixture interruption");
            assert.equal(tags.has(key(repository, tag)), false, "fixture overwrite attempted");
            tags.set(key(repository, tag), value);
            writes++;
        },
    };
    await assert.rejects(simulatePromotion(candidate, fixture), /fixture interruption/);
    assert.equal(writes, 7);
    interrupt = false;
    await simulatePromotion(candidate, fixture);
    assert.equal(writes, 20);
    for (const { repository, tag, digest: value } of deriveDestinations(candidate)) {
        assert.equal(tags.get(key(repository, tag)), value);
    }
    await simulatePromotion(candidate, fixture);
    assert.equal(writes, 20, "matching resume must not write");
    const conflictKey = key("si", candidate.version);
    tags.set(conflictKey, digest(99));
    await assert.rejects(simulatePromotion(candidate, fixture), /Destination mismatch/);
    assert.equal(writes, 20, "conflict must not write");
    assert.equal(tags.get(conflictKey), digest(99), "conflict must not be overwritten");
    console.log("Simulation only: fixture interruption, recovery, matching resume and conflict refusal passed; no candidate verified or published.");
}

if (process.argv.length !== 3 || process.argv[2] !== "--fixture") {
    console.error("Simulation only: exactly --fixture is required; live operations are unsupported.");
    process.exitCode = 1;
} else {
    rehearse().catch((error) => {
        console.error(`Simulation only: fixture rehearsal failed: ${error.message}`);
        process.exitCode = 1;
    });
}
