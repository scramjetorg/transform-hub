import { RunnerMessageCode } from "@scramjet/symbols";
import { StopSequenceMessage } from "@scramjet/types";
import testModel from "ava";

import { CommunicationHandler, IDProvider, MessageUtilities, isEncodedMessage, utf8StringStream, whenStreamWrote } from "@scramjet/model";
import { DataStream } from "scramjet";
import { Readable } from "stream";

testModel("IDProvider generates UUIDs validated by the CommonJS UUID runtime", t => {
    const id = IDProvider.generate();

    t.true(IDProvider.isValid(id));
    t.false(IDProvider.isValid("not-a-uuid"));
});

testModel("Serialization must return a message in the correct format", async t => {
    const stopMsg: StopSequenceMessage = { msgCode: RunnerMessageCode.STOP, timeout: 1000, canCallKeepalive: true };
    const serizalized = MessageUtilities.serializeMessage(stopMsg);

    t.is(JSON.stringify(serizalized), "[4001,{\"timeout\":1000,\"canCallKeepalive\":true}]");
});

testModel("Deserialization must return a message of correct type", async t => {
    const stopMsg: StopSequenceMessage = { msgCode: RunnerMessageCode.STOP, timeout: 1000, canCallKeepalive: true };
    const deserialized = MessageUtilities.deserializeMessage("[4001,{\"timeout\":1000,\"canCallKeepalive\":true}]");

    t.deepEqual(deserialized, stopMsg);
});

testModel("Message after being serizalized --> deserialized --> serizalized must be equal to the orginally serizalized message", async t => {
    const stopMsg: StopSequenceMessage = { msgCode: RunnerMessageCode.STOP, timeout: 1000, canCallKeepalive: true };
    const serizalized = MessageUtilities.serializeMessage(stopMsg);
    const deserialized = MessageUtilities.deserializeMessage(JSON.stringify(serizalized));
    const serializedAgain = MessageUtilities.serializeMessage(deserialized);

    t.is(JSON.stringify(serizalized), JSON.stringify(serializedAgain));
});

testModel("Deserialization must throw an error when an incorrect message code is provided", t => {
    const msg = "[-1,{\"delay\":1000,\"canCallKeepalive\":true}]";
    const error = t.throws(() => {
        MessageUtilities.deserializeMessage(msg);
    }, { instanceOf: TypeError });

    t.is(error.message, "Error while parsing a message.");
});

testModel("Deserialization must throw an error when a message is incorrectly serialized", t => {
    const msg = "[-1,{\"delay\":1000, \"canCallKeepalive\": true},-1";
    const error = t.throws(() => {
        MessageUtilities.deserializeMessage(msg);
    }, { instanceOf: TypeError });

    t.is(error.message, "Error while parsing a message.");
});

testModel("StreamHandler initializes manifest monitoring and control handler slots", t => {
    const communication = new CommunicationHandler();

    t.is(communication.addMonitoringHandler(RunnerMessageCode.MANIFEST_DECLARE, () => undefined), communication);
    t.is(communication.addControlHandler(RunnerMessageCode.MANIFEST_RESULT, () => undefined), communication);
});

testModel("UTF-8 control frames survive a split multibyte character", async t => {
    const bytes = Buffer.from('[4001,{"message":"żółć"}]\n');
    const split = bytes.indexOf(Buffer.from("ż")) + 1;
    const decoded = await utf8StringStream(Readable.from([bytes.subarray(0, split), bytes.subarray(split)])).JSONParse().toArray();
    t.deepEqual(decoded, [[4001, { message: "żółć" }]]);
    t.true(isEncodedMessage(decoded[0]));
    t.true(isEncodedMessage([4001]));
    t.false(isEncodedMessage({}));
});

testModel("whenStreamWrote writes the original object to the source", async t => {
    const source = new DataStream<[number, object]>();
    const output = source.JSONStringify();
    const result = output.toArray();
    await whenStreamWrote(source, [4001, { value: "ok" }]);
    source.end();
    t.deepEqual(await result, ['[4001,{"value":"ok"}]\n']);
});

testModel("whenStreamWrote waits for stream backpressure to drain", async t => {
    const source = new DataStream<number>({ highWaterMark: 1 });
    let finished = false;
    const pending = whenStreamWrote(source, 42).then(() => { finished = true; });
    await new Promise(resolve => setImmediate(resolve));
    t.false(finished);
    const values = source.toArray();
    await pending;
    source.end();
    t.deepEqual(await values, [42]);
});
