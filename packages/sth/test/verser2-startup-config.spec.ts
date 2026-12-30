import test from "ava";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { defaultConfig, parseCliOptions, sthOutboundVerser2Options } from "@scramjet/config";
import { loadVerser2StartupConfig } from "../src/verser2-startup-config";

test("commented JSONC endpoint is explicit through the STH startup loader", t => {
    const dir = mkdtempSync(join(tmpdir(), "sth-verser2-"));
    try {
        const path = join(dir, "config.jsonc");
        writeFileSync(path, '{\n // native Manager endpoint\n "verser2": { "hostUrl": "https://manager.example:2443" },\n "cpmId": "manager"\n}');
        const result = loadVerser2StartupConfig(defaultConfig.verser2, path, {}, {});
        t.true(result.verser2HostUrlExplicit);
        t.is(result.verser2.hostUrl, "https://manager.example:2443");
        t.is(result.fileConfig.cpmId, "manager");
        t.deepEqual(result.fileConfig.verser2, { hostUrl: "https://manager.example:2443" });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("comment-only JSONC config keeps the default endpoint implicit", t => {
    const dir = mkdtempSync(join(tmpdir(), "sth-verser2-"));
    try {
        const path = join(dir, "config.jsonc");
        writeFileSync(path, "// no endpoint configured\n");
        const result = loadVerser2StartupConfig(defaultConfig.verser2, path, {}, {});
        t.false(result.verser2HostUrlExplicit);
        t.is(result.verser2.hostUrl, defaultConfig.verser2.hostUrl);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("defaults remain implicit and CLI overrides env and file without losing provenance", t => {
    const dir = mkdtempSync(join(tmpdir(), "sth-verser2-"));
    try {
        const path = join(dir, "config.yaml");
        writeFileSync(path, "verser2:\n  hostUrl: https://file.example\n");
        t.false(loadVerser2StartupConfig(defaultConfig.verser2, undefined, {}, {}).verser2HostUrlExplicit);
        const env = { SCRAMJET_VERSER2_HOST_URL: "https://env.example" };
        const fromEnv = loadVerser2StartupConfig(defaultConfig.verser2, path, env, {});
        t.true(fromEnv.verser2HostUrlExplicit);
        t.is(fromEnv.verser2.hostUrl, "https://env.example");
        const cli = parseCliOptions({ argv: ["node", "sth", "--verser2-host-url", "https://cli.example"], options: sthOutboundVerser2Options });
        t.is(cli.verser2HostUrl, "https://cli.example");
        const fromCli = loadVerser2StartupConfig(defaultConfig.verser2, path, env, cli);
        t.true(fromCli.verser2HostUrlExplicit);
        t.is(fromCli.verser2.hostUrl, "https://cli.example");
        const alias = parseCliOptions({ argv: ["node", "sth", "--cpm-verser2-url", defaultConfig.verser2.hostUrl], options: sthOutboundVerser2Options });
        const fromAlias = loadVerser2StartupConfig(defaultConfig.verser2, undefined, {}, alias);
        t.true(fromAlias.verser2HostUrlExplicit);
        t.is(fromAlias.verser2.hostUrl, defaultConfig.verser2.hostUrl);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
