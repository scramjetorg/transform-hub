import { ReReadable } from "rereadable-stream";

import { Readable, Transform, Writable } from "stream";
import { StringDecoder } from "string_decoder";
import { StringStream } from "scramjet";
import { ObjLogger } from "@scramjet/obj-logger";

export class CommonLogsPipe {
    private static readonly MAX_LISTENERS = 200;

    private pipe: ReReadable;
    private readonly instreamPipes: Map<string, Readable> = new Map();

    logger = new ObjLogger(this);

    constructor(bufferLength = 1e5) {
        this.pipe = new ReReadable({ length: bufferLength });
        // drain the outStream so that it never pauses the participating inStreams from instances
        this.pipe.rewind().resume();
        this.pipe.setMaxListeners(CommonLogsPipe.MAX_LISTENERS);
    }

    public addInStream(hostId: string, stream: Readable): void {
        const decoder = new StringDecoder("utf8");
        const decoded = new Transform({
            writableObjectMode: true,
            transform(chunk, _encoding, callback) {
                try {
                    // v4 converted each incoming record with toString before splitting lines.
                    const text = Buffer.isBuffer(chunk) || chunk instanceof Uint8Array
                        ? decoder.write(chunk)
                        : decoder.end() + chunk.toString("utf8");
                    callback(null, text);
                } catch (error) {
                    callback(error as Error);
                }
            },
            flush(callback) {
                callback(null, decoder.end());
            }
        });
        const onSourceError = (error: Error) => decoded.destroy(error);
        stream.on("error", onSourceError);
        decoded.on("error", () => { /* ignore errors, as with the downstream catch */ });
        decoded.once("close", () => stream.removeListener("error", onSourceError));
        const instream = StringStream.from(stream.pipe(decoded))
            .lines()
            .map(line => `${hostId}: ${line}\n`)
            .catch((_error: any) => { /* ignore errors */ });

        instream.pipe(this.pipe, { end: false });
        this.instreamPipes.set(hostId, instream);
    }

    public removeInStream(hostId: string): void {
        const instream = this.instreamPipes.get(hostId);

        if (instream) {
            instream.unpipe(this.pipe);
            this.instreamPipes.delete(hostId);
        }
    }

    getIn(): Writable {
        return this.pipe;
    }

    getOut(): Readable {
        const out = this.pipe.rewind();

        this.pipe.setMaxListeners(CommonLogsPipe.MAX_LISTENERS);

        return out;
    }
}
