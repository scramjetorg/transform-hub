const { sys, createSolutionBuilderHost, createSolutionBuilder } = require("typescript");
const { existsSync, readFileSync, statSync } = require("fs");
const path = require("path");
const { join, dirname } = require("path");
const { globSync } = require("glob");
const { exec } = require("child_process");

const { access } = require("fs/promises");
const { cwd } = require("process");
const globrex = require("globrex");

function getDirectoriesFromGlobs(wd, globs, configName) {
    const matches = globs
        .map((pattern) => {
            try {
                return globSync(pattern, { cwd: wd }).sort();
            } catch (e) {
                e.message = `${e.message} [${pattern}]`;
                throw e;
            }
        })
        .flat();

    const packages = matches
        .filter((/** @type {string} x */ x) => !x.match(/(\/|^)node_modules\//))
        .filter((dir) => {
            try {
                return statSync(join(wd, dir)).isDirectory();
            } catch {
                return false;
            }
        })
        .filter((pkg) => existsSync(join(wd, pkg, configName)));

    /** Deduplicate while preserving first-seen order (overlapping workspace globs
     *  such as packages/* and modules/* can return the same directory twice). */
    return [...new Set(packages)];
}

function findClosestWorkspacePackageJSONLocation(_cwd = ".") {
    const wd = path.resolve(_cwd);
    const pathParts = wd.split(path.sep);

    while (pathParts.length) {
        const pkg = path.resolve(pathParts.join(path.sep), "package.json");

        if (existsSync(pkg)) {
            const contents = JSON.parse(readFileSync(pkg));
            if (contents.workspaces) return pkg;
        }
        pathParts.pop();
    }

    return findClosestPackageJSONLocation(wd);
}

const exists = async (name) => {
    try {
        await access(name);
        return true;
    } catch {
        return false;
    }
};

function toAbsolutePackageDirs(baseDir, packages) {
    return packages.map((pkgDir) => path.resolve(baseDir, pkgDir));
}

function makeTypescriptSolutionForPackageList(packages, configName) {
    const nodeSystem = createSolutionBuilderHost(sys);

    packages.forEach((packageDir) => {
        if (packageDir) {
            nodeSystem.readDirectory(packageDir);
        }
    });

    const rootnames = packages.map((x) => join(x, configName));
    const solution = createSolutionBuilder(nodeSystem, rootnames, {
        dry: false,
        assumeChangesOnlyAffectDirectDependencies: true,
        incremental: true,
        verbose: true
    });

    return solution;
}

function getTSDirectoriesFromPackage(_cwd = ".", pkg, workspaceFilter = [], tsConfigName = "tsconfig.json") {
    const baseDir = path.resolve(_cwd);

    if (!pkg.workspaces) return [baseDir];

    const workspaces = Array.isArray(pkg.workspaces) ? { default: pkg.workspaces } : pkg.workspaces;
    const globs = Object.entries(workspaces).flatMap(([key, entries]) => {
        if (workspaceFilter.length) if (!workspaceFilter.includes(key)) return [];

        return entries;
    });

    return toAbsolutePackageDirs(baseDir, getDirectoriesFromGlobs(baseDir, globs, tsConfigName));
}

const findClosestPackageJSONLocation = (_cwd = ".") => {
    const wd = path.resolve(_cwd);
    const pathParts = wd.split(path.sep);

    while (pathParts.length) {
        const pkg = path.resolve(pathParts.join(path.sep), "package.json");

        if (existsSync(pkg)) {
            return pkg;
        }
        pathParts.pop();
    }
    throw new Error(`Cannot find package.json anywhere in path "${wd}"`);
};

const readClosestPackageJSON = (wd) => {
    return require(findClosestPackageJSONLocation(wd));
};

function getPackageList(pkg, configName, opts) {
    const workspaceFilter = opts._.slice(1);

    let packages;

    if (opts.config) {
        packages = getTSDirectoriesFromPackage(dirname(opts.config), pkg, workspaceFilter, configName);
    } else if (opts.dirs) {
        packages = toAbsolutePackageDirs(cwd(), getDirectoriesFromGlobs(cwd(), opts._, configName));
    } else {
        packages = getTSDirectoriesFromPackage(opts._[0], pkg, workspaceFilter, configName);
    }
    return packages;
}

function getPackagesInWorkspace(pkgLocation, workspaces = []) {
    const pkg = JSON.parse(readFileSync(pkgLocation));
    const dir = dirname(pkgLocation);

    if (!workspaces.length) {
        if (!pkg.workspaces) return [dir];
        workspaces.push(...Object.values(pkg.workspaces).flat());
    } else {
        const nre = [];
        const yre = [];

        workspaces.forEach((pt) => {
            const not = pt.startsWith("!");
            const re = globrex(not ? pt.substr(1) : pt).regex;

            if (not) nre.push((x) => `${x}`.match(re));
            else yre.push((x) => `${x}`.match(re));
        });

        workspaces = Object.entries(pkg.workspaces)
            .filter(([x]) => {
                if (nre.some((re) => re(x))) return false;

                if (!yre.length) return true;
                return yre.some((re) => re(x));
            })
            .map(([, x]) => x)
            .flat();
    }

    return toAbsolutePackageDirs(dir, getDirectoriesFromGlobs(dir, workspaces, "package.json"));
}

async function runCommand(cmd, verbose, env = {}) {
    const stack = new Error().stack.split("\n").slice(2).join("\n");

    await new Promise((res, rej) => {
        const proc = exec(cmd, { env: { ...process.env, ...env } }).on("exit", (err) =>
            err ? rej(new Error(`Command exited with code ${err}, caused by call\n${stack}\n---`)) : res()
        );

        if (verbose) {
            console.error("Started command:", cmd);
            proc.stderr.pipe(process.stderr);
            proc.stdout.pipe(process.stdout);
        }
    });
}

module.exports = {
    runCommand,
    exists,
    getPackageList,
    findClosestPackageJSONLocation,
    findClosestWorkspacePackageJSONLocation,
    readClosestPackageJSON,
    getPackagesInWorkspace,
    getTSDirectoriesFromPackage,
    getDirectoriesFromGlobs,
    makeTypescriptSolutionForPackageList
};
