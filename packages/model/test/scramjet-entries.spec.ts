import test from "ava";
import { execFileSync } from "child_process";
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";

const bridge = resolve(__dirname, "../../model/src/scramjet-entries.js");

test("bridge retains the CommonJS entry when Framework ESM cannot resolve Core from cwd", t => {
    const cwd = mkdtempSync(join(tmpdir(), "scramjet-entries-cwd-"));
    try {
        const result = execFileSync(process.execPath, ["-e", `
            delete global.__filename;
            const bridge = require(process.argv[1]);
            bridge.loadScramjetEntries().then(entries => {
                if (entries.length !== 1 || typeof entries[0].BufferStream !== "function") process.exit(2);
                process.stdout.write("commonjs-only");
            }).catch(error => { console.error(error); process.exit(1); });
        `, bridge], { cwd, encoding: "utf8" });
        t.is(result, "commonjs-only");
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});

test("bridge propagates unrelated ESM failures, including a different Core require stack", t => {
    const cwd = mkdtempSync(join(tmpdir(), "scramjet-entries-error-"));
    try {
        const moduleDir = join(cwd, "node_modules", "scramjet");
        mkdirSync(moduleDir, { recursive: true });
        copyFileSync(bridge, join(cwd, "bridge.cjs"));
        writeFileSync(join(moduleDir, "package.json"), JSON.stringify({ exports: { require: "./index.cjs", import: "./index.mjs" } }));
        writeFileSync(join(moduleDir, "index.cjs"), "module.exports = {};\n");
        writeFileSync(join(moduleDir, "index.mjs"), `
            const error = new Error(process.env.FAILURE_MESSAGE);
            error.code = process.env.FAILURE_CODE;
            error.requireStack = ["/different/package.json"];
            throw error;
        `);
        for (const [code, message] of [["ERR_OTHER", "unexpected failure"], ["MODULE_NOT_FOUND", "Cannot find module 'scramjet-core'"]]) {
            const result = execFileSync(process.execPath, ["-e", `
                require(process.argv[1]).loadScramjetEntries().then(
                    () => process.exit(2),
                    error => process.stdout.write(error.code + ":" + error.message)
                );
            `, join(cwd, "bridge.cjs")], { cwd, encoding: "utf8", env: { ...process.env, FAILURE_CODE: code, FAILURE_MESSAGE: message } });
            t.is(result, `${code}:${message}`);
        }
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});
