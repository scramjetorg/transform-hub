"use strict";

const REPOSITORIES = ["build-packages", "multi-manager", "sth", "sth-iac", "si"];
const VARIANTS = ["debian", "debian-slim", "alpine"];
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const VERSION = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;

// Returns variant destinations first, then Debian aliases. No registry access.
function deriveDestinations(candidate) {
    if (!candidate || typeof candidate.version !== "string" || !VERSION.test(candidate.version)) {
        throw new Error("Invalid canonical version");
    }
    if (!Array.isArray(candidate.objects) || candidate.objects.length !== REPOSITORIES.length * VARIANTS.length) {
        throw new Error("Invalid candidate matrix");
    }
    const objects = new Map();
    for (const object of candidate.objects) {
        if (!object || !REPOSITORIES.includes(object.repository) || !VARIANTS.includes(object.variant)
            || typeof object.digest !== "string" || !DIGEST.test(object.digest)) {
            throw new Error("Invalid candidate object");
        }
        const key = `${object.repository}/${object.variant}`;
        if (objects.has(key)) throw new Error("Duplicate candidate object");
        objects.set(key, object.digest);
    }
    const variants = [];
    const aliases = [];
    for (const repository of REPOSITORIES) {
        for (const variant of VARIANTS) {
            const digest = objects.get(`${repository}/${variant}`);
            if (!digest) throw new Error("Incomplete candidate matrix");
            variants.push({ repository, tag: `${candidate.version}-${variant}`, digest });
            if (variant === "debian") aliases.push({ repository, tag: candidate.version, digest });
        }
    }
    return [...variants, ...aliases];
}

async function inspectCompatible(reader, destination) {
    const actual = await reader.inspectTag(destination.repository, destination.tag);
    if (actual !== null && actual !== destination.digest) {
        throw new Error(`Destination mismatch: ${destination.repository}:${destination.tag}`);
    }
    return actual;
}

async function preflightPromotion(candidate, reader) {
    const destinations = deriveDestinations(candidate);
    for (const { repository, digest } of destinations.slice(0, 15)) {
        if (await reader.readSource(repository, digest) !== digest) {
            throw new Error(`Source mismatch: ${repository}@${digest}`);
        }
    }
    for (const destination of destinations) await inspectCompatible(reader, destination);
    return destinations;
}

// The injected writer is for an offline fixture only; this module has no registry client.
async function simulatePromotion(candidate, fixtureRegistry) {
    const destinations = await preflightPromotion(candidate, fixtureRegistry);
    const variants = destinations.slice(0, 15);
    const aliases = destinations.slice(15);
    async function promote(entries) {
        for (const destination of entries) {
            if (await inspectCompatible(fixtureRegistry, destination) === null) {
                await fixtureRegistry.writeTag(destination.repository, destination.tag, destination.digest);
            }
        }
    }
    async function verify(entries) {
        for (const destination of entries) {
            if (await inspectCompatible(fixtureRegistry, destination) !== destination.digest) {
                throw new Error(`Destination absent: ${destination.repository}:${destination.tag}`);
            }
        }
    }
    await promote(variants);
    await verify(variants);
    await promote(aliases);
    await verify(destinations);
    return destinations;
}

module.exports = { deriveDestinations, preflightPromotion, simulatePromotion };
