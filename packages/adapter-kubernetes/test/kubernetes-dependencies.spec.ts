import test from "ava";
import { createReadStream, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { c, x } from "tar";
import { KubernetesInstanceAdapter } from "../src/kubernetes-instance-adapter";
import { KubernetesSequenceAdapter } from "../src/kubernetes-sequence-adapter";
import { Readable } from "stream";

test("loads the Kubernetes API host from kubeconfig YAML", t => {
    const root = mkdtempSync(join(tmpdir(), "scramjet-kubeconfig-"));
    const authConfigPath = join(root, "config.yaml");

    t.teardown(() => rmSync(root, { recursive: true, force: true }));
    writeFileSync(authConfigPath, "clusters:\n  - cluster:\n      server: https://localhost:6443\n");

    const adapter = new KubernetesInstanceAdapter({
        adapters: {
            kubernetes: {
                authConfigPath,
                namespace: "default",
                sthPodHost: ":auto",
                runnerImages: { node: "runner-node", python3: "runner-python", bun: "runner-bun" },
                sequencesRoot: root
            }
        }
    } as any);

    t.is((adapter as any).sthHost, "localhost");
});

test("extracts a gzip archive using the adapter tar API", async t => {
    const root = mkdtempSync(join(tmpdir(), "scramjet-kubernetes-tar-"));
    const source = join(root, "source");
    const destination = join(root, "destination");
    const archive = join(root, "sequence.tar.gz");

    t.teardown(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(source);
    mkdirSync(destination);
    writeFileSync(join(source, "package.json"), JSON.stringify({ name: "sequence" }));

    await c({ cwd: source, file: archive, gzip: true }, ["package.json"]);
    await x({ cwd: destination, file: archive });

    t.deepEqual(JSON.parse(readFileSync(join(destination, "package.json"), "utf8")), { name: "sequence" });
});

test("identify stores and extracts the complete archive and removes invalid partials", async t => {
    const root = mkdtempSync(join(tmpdir(), "scramjet-kube-identify-"));
    t.teardown(() => rmSync(root, { recursive: true, force: true }));
    const source = join(root, "source");
    const sequencesRoot = join(root, "sequences");
    mkdirSync(source);
    mkdirSync(sequencesRoot);
    writeFileSync(join(source, "package.json"), JSON.stringify({ name: "kube-sequence", main: "index.js", engines: { node: "*" } }));
    writeFileSync(join(source, "index.js"), "module.exports = () => {};\n");
    const archive = join(root, "source.tar.gz");
    await c({ cwd: source, file: archive, gzip: true }, ["package.json", "index.js"]);
    const adapter = new KubernetesSequenceAdapter({ adapters: { kubernetes: {
        namespace: "default", sthPodHost: "localhost", runnerImages: { node: "node", python3: "python", bun: "bun" }, sequencesRoot
    } } } as any);
    await adapter.init();
    const config = await adapter.identify(createReadStream(archive), "valid");
    t.is(config.name, "kube-sequence");
    t.deepEqual(readFileSync(join(adapter.sequenceWorkdir, "valid.tar.gz")), readFileSync(archive));
    await t.throwsAsync(() => adapter.identify(Readable.from([Buffer.from("invalid")]), "invalid"));
    t.false(existsSync(join(sequencesRoot, "invalid")));
    t.false(existsSync(join(adapter.sequenceWorkdir, "invalid.tar.gz")));
});
