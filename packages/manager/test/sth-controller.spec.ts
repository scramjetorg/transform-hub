import test from "ava";
import { PassThrough } from "stream";
import { StringStream } from "scramjet";
import { CPMMessageCode } from "@scramjet/symbols";
import { STHController } from "../src/lib/sth-controller";

test("STH controller preserves UTF-8 input and emits pre-encoded control frames", async t => {
    const controller = new STHController("hub", { brokerTransport: {} as any, routeDomain: "hub" });
    const input = new PassThrough();
    const output = new PassThrough();
    const chunks: Buffer[] = [];
    output.on("data", chunk => chunks.push(Buffer.from(chunk)));
    controller.communicationChannel = input;
    controller.communicationStream = new StringStream();
    controller.communicationStream.pipe(output);
    t.teardown(() => { controller.dispose(); output.destroy(); });

    const received = new Promise<unknown>(resolve => controller.once("event", resolve));
    controller.hookupStream();
    const bytes = Buffer.from(JSON.stringify([CPMMessageCode.EVENT, { eventName: "zażółć" }]) + "\n");
    const split = bytes.indexOf(Buffer.from("ż")) + 1;
    input.write(bytes.subarray(0, split));
    input.write(bytes.subarray(split));
    t.deepEqual(await received, { eventName: "zażółć" });
    await controller.askToReconnect();
    t.is(Buffer.concat(chunks).toString("utf8"), JSON.stringify([CPMMessageCode.DO_RECONNECT]) + "\n");
});
