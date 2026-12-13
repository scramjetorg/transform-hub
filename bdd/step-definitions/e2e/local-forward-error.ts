import { After, Given, Then, When } from "@cucumber/cucumber";
import { strict as assert } from "node:assert";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import type { CustomWorld } from "../world";
import { resolvePublishedModule } from "../../lib/published-artifacts";

type State = { child: ChildProcess; output: string; exited: Promise<[number | null, NodeJS.Signals | null]> };

After(function(this: CustomWorld) {
    const state = this.resources.localForwardError as State | undefined;
    if (state?.child.exitCode === null) state.child.kill();
    delete this.resources.localForwardError;
});

Given("a local routed forward response has started streaming", async function(this: CustomWorld) {
    const child = fork(resolve(__dirname, "../../lib/local-forward-error-child.cjs"), [resolvePublishedModule("@scramjet/api-server")], { stdio: ["ignore", "pipe", "pipe", "ipc"] });
    const state: State = { child, output: "", exited: once(child, "exit") as State["exited"] };
    this.resources.localForwardError = state;
    child.stderr!.on("data", chunk => { state.output += chunk; });
    const outcome = await Promise.race([once(child, "message"), state.exited.then(() => ["exit"])]);
    assert.equal(outcome[0], "started", `child exited before streaming: ${state.output}`);
});

When("the upstream response body fails asynchronously", function(this: CustomWorld) {
    (this.resources.localForwardError as State).child.send!("fail");
});

Then("the local hub boundary survives and serves an independent request", async function(this: CustomWorld) {
    const state = this.resources.localForwardError as State;
    const outcome = await Promise.race([once(state.child, "message"), state.exited.then(() => ["exit"])]);
    assert.equal(outcome[0], "alive", `child failed after response error: ${state.output}`);
    const [code] = await state.exited;
    assert.equal(code, 0, state.output);
});
