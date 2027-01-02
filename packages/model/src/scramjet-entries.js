// Keep this bridge as JavaScript: compiling import() to require() loses the ESM entrypoint.
exports.loadScramjetEntries = async () => {
    const commonjs = require("scramjet");
    try {
        return [commonjs, await import("scramjet")];
    } catch (error) {
        // Framework 5.0.0 resolves its ESM Core dependency from cwd/package.json.
        if (error?.code === "MODULE_NOT_FOUND" &&
            error.message?.split("\n", 1)[0] === "Cannot find module 'scramjet-core'" &&
            Array.isArray(error.requireStack) && error.requireStack.length === 1 &&
            error.requireStack[0] === require("path").join(process.cwd(), "package.json")) {
            return [commonjs];
        }
        throw error;
    }
};
