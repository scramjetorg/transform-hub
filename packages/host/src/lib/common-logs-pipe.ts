import { ReReadable } from "rereadable-stream";

import { PassThrough, Readable, Writable } from "stream";
import { StringStream } from "scramjet";

export class CommonLogsPipe {
    private pipe: ReReadable;

    constructor(bufferLength = 1e5) {
        this.pipe = new ReReadable({ length: bufferLength });
        // drain the outStream so that it never pauses the participating inStreams from Instances
        this.pipe.rewind().resume();
    }

    public addInStream(instanceId: string, stream: Readable): void {
        const decoded = new PassThrough().setEncoding("utf8");
        StringStream.from(stream.pipe(decoded))
            .lines()
            .map(line => `${instanceId}: ${line}\n`)
            .pipe(this.pipe, { end: false });
    }

    getIn(): Writable {
        return this.pipe;
    }

    getOut(): Readable {
        return this.pipe.rewind();
    }
}
