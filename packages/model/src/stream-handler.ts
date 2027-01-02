import { ObjLogger } from "@scramjet/obj-logger";
import { CommunicationChannel as CC, CPMMessageCode, RunnerMessageCode } from "@scramjet/symbols";
import {
    ControlMessageCode,
    ControlMessageHandler,
    DownstreamStreamsConfig,
    EncodedControlMessage,
    EncodedMonitoringMessage,
    ICommunicationHandler,
    IObjectLogger,
    InstanceConnectionInfo,
    LoggerOutput,
    MaybePromise,
    MessageDataType,
    MonitoringMessageCode,
    MonitoringMessageHandler,
    MutatingMonitoringMessageHandler,
    PassThoughStream,
    UpstreamStreamsConfig,
    WritableStream
} from "./types";

import { DataStream, StringStream } from "scramjet";
import { PassThrough, Readable, Writable } from "stream";

/** Use Core's backpressure-aware write, which is present at runtime but absent from its declarations. */
export function whenStreamWrote<T>(stream: DataStream<T>, chunk: T): Promise<void> {
    return (stream as DataStream<T> & { whenWrote(value: T): Promise<void> }).whenWrote(chunk);
}

/** Decode text across transport chunk boundaries before Framework sees it. */
export function utf8StringStream(stream: Readable): StringStream {
    return StringStream.from(stream.setEncoding("utf8"));
}

/** Control frames may omit the payload, for example a reconnect request. */
export function isEncodedMessage(value: unknown): value is [number, any] {
    return Array.isArray(value) && value.length > 0 && typeof value[0] === "number";
}

export type ConfiguredMessageHandler<T extends RunnerMessageCode | CPMMessageCode> = {
    handler: MutatingMonitoringMessageHandler<T extends MonitoringMessageCode ? T : never>
    blocking: boolean
} | {
    handler: ControlMessageHandler<T extends ControlMessageCode ? T : never>
    blocking: boolean
};

type MonitoringMessageHandlerList = {
    [key: number]: ConfiguredMessageHandler<any>[];
    [RunnerMessageCode.ACKNOWLEDGE]: ConfiguredMessageHandler<RunnerMessageCode.ACKNOWLEDGE>[];
    [RunnerMessageCode.DESCRIBE_SEQUENCE]: ConfiguredMessageHandler<RunnerMessageCode.DESCRIBE_SEQUENCE>[];
    [RunnerMessageCode.STATUS]: ConfiguredMessageHandler<RunnerMessageCode.STATUS>[];
    [RunnerMessageCode.ALIVE]: ConfiguredMessageHandler<RunnerMessageCode.ALIVE>[];
    [RunnerMessageCode.ERROR]: ConfiguredMessageHandler<RunnerMessageCode.ERROR>[];
    [RunnerMessageCode.MONITORING]: ConfiguredMessageHandler<RunnerMessageCode.MONITORING>[];
    [RunnerMessageCode.PING]: ConfiguredMessageHandler<RunnerMessageCode.PING>[];
    [RunnerMessageCode.PANG]: ConfiguredMessageHandler<RunnerMessageCode.PANG>[];
    [RunnerMessageCode.READY]: ConfiguredMessageHandler<RunnerMessageCode.READY>[];
    [RunnerMessageCode.MANIFEST_DECLARE]: ConfiguredMessageHandler<RunnerMessageCode.MANIFEST_DECLARE>[];
    [RunnerMessageCode.SEQUENCE_STOPPED]: ConfiguredMessageHandler<RunnerMessageCode.SEQUENCE_STOPPED>[];
    [RunnerMessageCode.SEQUENCE_COMPLETED]: ConfiguredMessageHandler<RunnerMessageCode.SEQUENCE_COMPLETED>[];
    [RunnerMessageCode.EVENT]: ConfiguredMessageHandler<RunnerMessageCode.EVENT>[];
    [CPMMessageCode.EVENT]: ConfiguredMessageHandler<CPMMessageCode.EVENT>[];
    [CPMMessageCode.LOAD]: ConfiguredMessageHandler<CPMMessageCode.LOAD>[];
    [CPMMessageCode.NETWORK_INFO]: ConfiguredMessageHandler<CPMMessageCode.NETWORK_INFO>[];
    [RunnerMessageCode.STORAGE]: ConfiguredMessageHandler<RunnerMessageCode.STORAGE>[];
    [RunnerMessageCode.STORAGE_UPDATE]: ConfiguredMessageHandler<RunnerMessageCode.STORAGE_UPDATE>[];
};

type ControlMessageHandlerList = {
    [key: number]: ConfiguredMessageHandler<any>[];
    [RunnerMessageCode.KILL]: ConfiguredMessageHandler<RunnerMessageCode.KILL>[];
    [RunnerMessageCode.MONITORING_RATE]: ConfiguredMessageHandler<RunnerMessageCode.MONITORING_RATE>[];
    [RunnerMessageCode.MONITORING_REPLY]: ConfiguredMessageHandler<RunnerMessageCode.MONITORING_REPLY>[];
    [RunnerMessageCode.STOP]: ConfiguredMessageHandler<RunnerMessageCode.STOP>[];
    [RunnerMessageCode.PONG]: ConfiguredMessageHandler<RunnerMessageCode.PONG>[];
    [RunnerMessageCode.SET]: ConfiguredMessageHandler<RunnerMessageCode.SET>[];
    [RunnerMessageCode.MANIFEST_RESULT]: ConfiguredMessageHandler<RunnerMessageCode.MANIFEST_RESULT>[];
    [RunnerMessageCode.INPUT_CONTENT_TYPE]: ConfiguredMessageHandler<RunnerMessageCode.PONG>[];
    [RunnerMessageCode.EVENT]: ConfiguredMessageHandler<RunnerMessageCode.EVENT>[];
    [CPMMessageCode.EVENT]: ConfiguredMessageHandler<CPMMessageCode.EVENT>[];
    [CPMMessageCode.STH_ID]: ConfiguredMessageHandler<CPMMessageCode.STH_ID>[];
    [CPMMessageCode.KEY_REVOKED]: ConfiguredMessageHandler<CPMMessageCode.KEY_REVOKED>[];
    [CPMMessageCode.LIMIT_EXCEEDED]: ConfiguredMessageHandler<CPMMessageCode.LIMIT_EXCEEDED>[];
    [CPMMessageCode.ID_DROP]: ConfiguredMessageHandler<CPMMessageCode.ID_DROP>[];
    [RunnerMessageCode.STORAGE] : ConfiguredMessageHandler<RunnerMessageCode.STORAGE>[];
    [RunnerMessageCode.STORAGE_UPDATE] : ConfiguredMessageHandler<RunnerMessageCode.STORAGE_UPDATE>[];
};

export class CommunicationHandler implements ICommunicationHandler {
    logger: IObjectLogger;

    upstreams?: UpstreamStreamsConfig;
    downstreams?: DownstreamStreamsConfig;

    private loggerPassThrough: PassThoughStream<string>;
    private controlPassThrough: DataStream<EncodedControlMessage>;
    private monitoringPassThrough: DataStream<EncodedMonitoringMessage>;

    private _piped?: boolean;

    // private monitoringHandlers: MonitoringMessageHandler<MonitoringMessageCode>[] = [];
    // private controlHandlers: ControlMessageHandler<ControlMessageCode>[] = [];

    private monitoringHandlerHash: MonitoringMessageHandlerList = {
        [RunnerMessageCode.ACKNOWLEDGE]: [],
        [RunnerMessageCode.DESCRIBE_SEQUENCE]: [],
        [RunnerMessageCode.STATUS]: [],
        [RunnerMessageCode.ALIVE]: [],
        [RunnerMessageCode.ERROR]: [],
        [RunnerMessageCode.MONITORING]: [],
        [RunnerMessageCode.EVENT]: [],
        [RunnerMessageCode.PING]: [],
        [RunnerMessageCode.PANG]: [],
        [RunnerMessageCode.READY]: [],
        [RunnerMessageCode.MANIFEST_DECLARE]: [],
        [RunnerMessageCode.SEQUENCE_STOPPED]: [],
        [RunnerMessageCode.SEQUENCE_COMPLETED]: [],
        [CPMMessageCode.EVENT]: [],
        [CPMMessageCode.LOAD]: [],
        [CPMMessageCode.NETWORK_INFO]: [],
        [RunnerMessageCode.STORAGE]: [],
        [RunnerMessageCode.STORAGE_UPDATE]: [],
    };
    private controlHandlerHash: ControlMessageHandlerList = {
        [RunnerMessageCode.KILL]: [],
        [RunnerMessageCode.MONITORING_RATE]: [],
        [RunnerMessageCode.MONITORING_REPLY]: [],
        [RunnerMessageCode.STOP]: [],
        [RunnerMessageCode.EVENT]: [],
        [RunnerMessageCode.PONG]: [],
        [RunnerMessageCode.SET]: [],
        [RunnerMessageCode.MANIFEST_RESULT]: [],
        [RunnerMessageCode.INPUT_CONTENT_TYPE]: [],
        [CPMMessageCode.EVENT]: [],
        [CPMMessageCode.STH_ID]: [],
        [CPMMessageCode.KEY_REVOKED]: [],
        [CPMMessageCode.LIMIT_EXCEEDED]: [],
        [CPMMessageCode.ID_DROP]: [],
        [RunnerMessageCode.STORAGE]: [],
        [RunnerMessageCode.STORAGE_UPDATE]: [],
    };

    constructor() {
        this.logger = new ObjLogger(this);

        this.controlPassThrough = new DataStream();
        this.monitoringPassThrough = new DataStream();
        this.loggerPassThrough = new PassThrough();

        this.logger.trace("CommunicationHandler created");
    }

    safeHandle(promisePotentiallyRejects: MaybePromise<any>): void {
        Promise.resolve(promisePotentiallyRejects).catch(
            (e: any) => this.logger.error("Safe handler. Provided method failed", e?.stack || e) // TODO: push this to log file
        );
    }

    getMonitorStream(): DataStream {
        return this.monitoringPassThrough.pipe(new DataStream());
    }

    getStdio(): { stdin: Writable; stdout: Readable; stderr: Readable; } {
        if (!this.downstreams) {
            this.logger.error("Downstreams not set");
            throw new Error("Streams not attached");
        }

        return {
            stdin: this.downstreams[CC.STDIN] as Writable,
            stdout: this.downstreams[CC.STDOUT] as Readable,
            stderr: this.downstreams[CC.STDERR] as Readable
        };
    }

    hookUpstreamStreams(streams: UpstreamStreamsConfig): this {
        this.upstreams = streams;
        return this;
    }

    hookDownstreamStreams(streams: DownstreamStreamsConfig): this {
        this.downstreams = streams;
        return this;
    }

    waitForHandshake(): Promise<InstanceConnectionInfo> {
        return new Promise((res) => {
            this.addMonitoringHandler(RunnerMessageCode.PING, (msg) => {
                res(msg);
            });
        });
    }

    pipeMessageStreams() {
        if (this._piped) {
            this.logger.error("pipeMessageStreams called twice");
            throw new Error("pipeMessageStreams called twice");
        }

        this._piped = true;

        if (!this.downstreams || !this.upstreams) {
            this.logger.error("Streams not attached");
            throw new Error("Streams not hooked");
        }

        this.downstreams[CC.LOG].pipe(this.loggerPassThrough).pipe(this.upstreams[CC.LOG]);

        const monitoringOutput = utf8StringStream(this.downstreams[CC.MONITORING] as Readable)
            .JSONParse()
            .catch((error: any) => {
                this.logger.error("Can't parse message in monitoring stream", error.chunk);
            })
            .filter(isEncodedMessage)
            .map(async (value) => {
                if (!isEncodedMessage(value)) throw new TypeError("Invalid monitoring message");
                const message: EncodedMonitoringMessage = value;
                const monHash = this.monitoringHandlerHash as Record<number, ConfiguredMessageHandler<any>[]>;
                const monCode = message[0] as unknown as number;
                // TODO: WARN if (!monHash[monCode])
                if (monHash[monCode]?.length) {
                    let currentMessage = message as any;

                    for (const item of monHash[monCode]) {
                        const { handler, blocking } = item;
                        const result = handler(currentMessage);

                        if (blocking) {
                            currentMessage = await result;
                        } else {
                            this.safeHandle(result);
                        }
                    }

                    return currentMessage as EncodedMonitoringMessage;
                }

                return message;
            })
            .pipe(this.monitoringPassThrough)
            .JSONStringify();

        monitoringOutput.pipe(this.upstreams[CC.MONITORING]);

        utf8StringStream(this.upstreams[CC.CONTROL] as Readable)
            .JSONParse()
            .catch((error: any) => {
                this.logger.error("Can't parse message in control stream", error.chunk);
            })
            .filter(isEncodedMessage)
            .map(async (value) => {
                if (!isEncodedMessage(value)) throw new TypeError("Invalid control message");
                const message: EncodedControlMessage = value;
                const ctrlHash = this.controlHandlerHash as Record<number, ConfiguredMessageHandler<any>[]>;
                const ctrlCode = message[0] as unknown as number;
                // TODO: WARN if (!ctrlHash[ctrlCode])
                if (ctrlHash[ctrlCode]?.length) {
                    let currentMessage = message as any;

                    for (const item of ctrlHash[ctrlCode]) {
                        const { handler, blocking } = item;
                        const result = handler(currentMessage);

                        if (blocking) {
                            currentMessage = await result;
                        } else {
                            this.safeHandle(result);
                        }
                    }

                    return currentMessage as EncodedMonitoringMessage;
                }

                return message;
            })
            .pipe(this.controlPassThrough)
            .JSONStringify()
            .pipe(this.downstreams[CC.CONTROL]);

        return this;
    }

    areStreamsHooked() {
        return typeof this.upstreams !== "undefined" && typeof this.downstreams !== "undefined";
    }

    getLogOutput(): LoggerOutput {
        return { out: this.loggerPassThrough, err: this.loggerPassThrough };
    }

    pipeStdio(): this {
        if (!this.downstreams || !this.upstreams) {
            this.logger.error("Streams not hooked");
            throw new Error("Streams not hooked");
        }

        this.upstreams[CC.STDIN].pipe(this.downstreams[CC.STDIN]);
        this.downstreams[CC.STDOUT].pipe(this.upstreams[CC.STDOUT]);
        this.downstreams[CC.STDERR].pipe(this.upstreams[CC.STDERR]);

        return this;
    }

    pipeDataStreams(): this {
        if (!this.downstreams || !this.upstreams) {
            this.logger.error("Streams not hooked");
            throw new Error("Streams not hooked");
        }

        /**
         * @analyze-how-to-pass-in-out-streams
         * Pipe upstream input stream to a Sequence to downstream input stream.
         * Pipe downstream output stream from a Sequence to upstream output stream.
         */
        this.upstreams[CC.IN].pipe(this.downstreams[CC.IN]);
        this.downstreams[CC.OUT].pipe(this.upstreams[CC.OUT]);

        if (this.upstreams[CC.REQUESTS] && this.downstreams[CC.REQUESTS] !== undefined) {
            this.upstreams[CC.REQUESTS]?.pipe(this.downstreams[CC.REQUESTS] as WritableStream<any>);
        }

        return this;
    }

    addMonitoringHandler<T extends MonitoringMessageCode>(
        _code: T,
        handler: MonitoringMessageHandler<T> | MutatingMonitoringMessageHandler<T>,
        blocking: boolean = false
    ): this {
        (this.monitoringHandlerHash as Record<number, ConfiguredMessageHandler<any>[]>)[_code as unknown as number].push({
            handler,
            blocking
        } as any);

        return this;
    }

    addControlHandler<T extends ControlMessageCode>(
        _code: T,
        handler: ControlMessageHandler<T>,
        blocking: boolean = false
    ): this {
        (this.controlHandlerHash as Record<number, ConfiguredMessageHandler<any>[]>)[_code as unknown as number].push({
            handler,
            blocking
        } as any);

        return this;
    }

    async sendMonitoringMessage<T extends MonitoringMessageCode>(code: T, msg: MessageDataType<T>): Promise<void> {
        const encoded: EncodedMonitoringMessage = [code, msg];

        await whenStreamWrote(this.monitoringPassThrough, encoded);
    }

    async sendControlMessage<T extends ControlMessageCode>(code: T, msg: MessageDataType<T>): Promise<void> {
        const encoded: EncodedControlMessage = [code, msg];

        await whenStreamWrote(this.controlPassThrough, encoded);
    }
}
