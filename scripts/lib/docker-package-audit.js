const path = require("node:path").posix;

// npm's lockfile keys use slash-separated node_modules paths on every OS.
function installedName(location) {
    const parts = location.split("node_modules/");
    if (parts.length < 2) throw new Error(`Invalid package location: ${location}`);
    const name = parts[parts.length - 1];
    if (!name || name.includes("/node_modules/") || (name.startsWith("@") ? name.split("/").length !== 2 : name.includes("/"))) {
        throw new Error(`Invalid package location: ${location}`);
    }
    return name;
}

function resolveDependency(packages, location, name) {
    let parent = location;
    while (true) {
        const key = parent ? `${parent}/node_modules/${name}` : `node_modules/${name}`;
        if (Object.hasOwn(packages, key)) return key;
        if (!parent) return undefined;
        const marker = parent.lastIndexOf("/node_modules/");
        parent = marker < 0 ? "" : parent.slice(0, marker);
    }
}

function aliasTarget(spec) {
    if (typeof spec !== "string" || !spec.startsWith("npm:")) return undefined;
    const match = /^npm:((?:@[^/]+\/)?[^@/]+)(?:@.*)?$/.exec(spec);
    return match && match[1];
}

/** Audit every lock entry, returning candidate packages reachable from the root.
 * Candidate filenames are basenames stored in the root's tarballs/ directory.
 */
function auditDockerPackageLock(lock, candidates, workspaceNames, publicOfca) {
    if (!lock || lock.lockfileVersion !== 3 || !lock.packages || !lock.packages[""] || !(candidates instanceof Map) || !(workspaceNames instanceof Set)) {
        throw new Error("Expected a v3 lockfile, candidate Map and workspace Set");
    }
    const packages = lock.packages;
    const identities = new Map();
    const edges = new Map();
    for (const [location, entry] of Object.entries(packages)) {
        if (!entry || typeof entry !== "object") throw new Error(`Invalid lock entry: ${location}`);
        if (location && (entry.link || entry.dev)) throw new Error(`Link or development lock entry: ${location}`);
        if (location) installedName(location);
        const outgoing = [];
        for (const section of ["dependencies", "optionalDependencies", "peerDependencies"]) {
            for (const [name, spec] of Object.entries(entry[section] || {})) {
                const target = resolveDependency(packages, location, name);
                const alias = aliasTarget(spec);
                if (typeof spec === "string" && spec.startsWith("npm:") && !alias) throw new Error(`Invalid alias: ${name}@${spec}`);
                if (!target) {
                    if (section === "dependencies" && !Object.hasOwn(entry.optionalDependencies || {}, name) && (workspaceNames.has(name) || workspaceNames.has(alias) || candidates.has(name) || candidates.has(alias))) {
                        throw new Error(`Missing first-party dependency: ${name}`);
                    }
                    continue;
                }
                outgoing.push(target);
                if (alias) {
                    const previous = identities.get(target);
                    if (previous && previous !== alias) throw new Error(`Conflicting aliases at ${target}`);
                    identities.set(target, alias);
                }
            }
        }
        edges.set(location, outgoing);
    }
    const found = new Map();
    for (const [location, entry] of Object.entries(packages)) {
        if (!location) continue;
        const name = installedName(location);
        const alias = identities.get(location);
        const identity = entry.name || alias || name;
        if (alias && entry.name && alias !== entry.name) throw new Error(`Alias identity mismatch: ${location}`);
        if ([name, identity, alias].includes("@scramjet/ofca") || (publicOfca && entry.resolved === publicOfca.resolved)) {
            if (!publicOfca || name !== "@scramjet/ofca" || identity !== name || alias || entry.version !== publicOfca.version || entry.resolved !== publicOfca.resolved || entry.integrity !== publicOfca.integrity) throw new Error(`Public OFCA lock mismatch: ${location}`);
            continue;
        }
        if (!alias && (workspaceNames.has(name) || candidates.has(name)) && identity !== name) throw new Error(`Package identity mismatch: ${location}`);
        const firstParty = [name, identity, alias].some((value) => typeof value === "string" && (value.startsWith("@scramjet/") || workspaceNames.has(value) || candidates.has(value)));
        if (!firstParty) continue;
        const candidate = candidates.get(identity);
        if (!candidate) throw new Error(`First-party fallback: ${identity} at ${location}`);
        if (typeof candidate.filename !== "string" || !candidate.filename || path.basename(candidate.filename) !== candidate.filename || candidate.filename === "." || candidate.filename === ".." || candidate.filename.includes("\\")) throw new Error(`Invalid candidate filename: ${identity}`);
        if (typeof candidate.version !== "string" || !candidate.version || typeof candidate.integrity !== "string" || !candidate.integrity) throw new Error(`Invalid candidate identity: ${identity}`);
        if (entry.version !== candidate.version || entry.resolved !== `file:tarballs/${candidate.filename}` || entry.integrity !== candidate.integrity) {
            throw new Error(`Candidate lock mismatch: ${identity} at ${location}`);
        }
        found.set(location, { name: identity, location, filename: candidate.filename });
    }
    const reachable = new Set([""]);
    const queue = [""];
    for (let i = 0; i < queue.length; i++) {
        for (const location of edges.get(queue[i]) || []) if (!reachable.has(location)) { reachable.add(location); queue.push(location); }
    }
    return [...found].filter(([location]) => reachable.has(location)).map(([, value]) => value);
}

module.exports = { auditDockerPackageLock };
