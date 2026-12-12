import { Readable } from "stream";
import { uploadMultipart, MultipartApi } from "./s3-multipart";

const DEFAULT_REGION = "us-east-1";
const PART_RETRIES = 3;
const MAX_ERROR_BYTES = 64 * 1024;

export interface ManagerObjectWriteResult {
    etag?: string;
    versionId?: string | null;
}

export interface ManagerObjectClientConfig {
    endPoint: string;
    port?: number;
    useSSL?: boolean;
    region?: string;
    accessKey?: string;
    secretKey?: string;
}

export interface ManagerObjectClient {
    statObject(bucket: string, key: string): Promise<unknown>;
    getObject(bucket: string, key: string, signal?: AbortSignal): Promise<Readable>;
    putObject(bucket: string, key: string, body: Buffer | Readable, size?: number, metadata?: Record<string, string>, signal?: AbortSignal): Promise<ManagerObjectWriteResult>;
    removeObject(bucket: string, key: string): Promise<void>;
}

type Method = (params: Record<string, unknown>) => Promise<any>;
type S3 = Record<string, Method>;
type SdkClient = { S3: S3 };

function writeResult(result: any): ManagerObjectWriteResult {
    const tag = result?.ETag;
    return { etag: typeof tag === "string" ? tag.replace(/^"|"$/g, "") : undefined, versionId: result?.VersionId ?? null };
}

function objectKey(key: string): string {
    const segments = key.split("/");
    if (segments.some(segment => !segment || segment === "." || segment === "..")) {
        throw new Error("Object key must not contain empty, '.' or '..' segments");
    }
    return segments.map(segment => encodeURIComponent(segment).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)).join("/");
}

// aws-lite's streaming error payload is a stream, unlike its normal parsed XML errors.
async function getError(input: any): Promise<any> {
    const payload = input.error;
    if (payload && typeof payload[Symbol.asyncIterator] === "function") {
        const chunks: Buffer[] = [];
        let length = 0;
        for await (const chunk of payload) {
            const bytes = Buffer.from(chunk);
            length += bytes.length;
            if (length > MAX_ERROR_BYTES) {
                payload.destroy();
                break;
            }
            chunks.push(bytes);
        }
        if (length <= MAX_ERROR_BYTES && length) {
            try {
                const { parseXML } = require("@aws-lite/client/src/lib");
                input.error = parseXML(Buffer.concat(chunks));
            } catch {
                input.error = {};
            }
        } else input.error = {};
    }
    if (!input.error || typeof input.error !== "object") input.error = {};
    if (!input.error.Code && !input.error.code && input.statusCode === 404) input.error.code = "NotFound";
    return input;
}

export function createManagerObjectClient(config: ManagerObjectClientConfig): ManagerObjectClient {
    const { endPoint, port, accessKey, secretKey } = config;
    if (!endPoint || !accessKey || !secretKey) throw new Error("S3 endpoint and explicit credentials are required");
    const host = endPoint.includes(":") && !endPoint.startsWith("[") ? `[${endPoint}]` : endPoint;
    const origin = `${config.useSSL === false ? "http" : "https"}://${host}${port ? `:${port}` : ""}`;
    const regions = new Map<string, Promise<string>>();
    const clients = new Map<string, Promise<SdkClient>>();

    function sdk(region: string, retries: number): Promise<SdkClient> {
        const key = `${region}:${retries}`;
        let client = clients.get(key);
        if (!client) {
            client = (async () => {
                // Use the pinned private factory to avoid the ambient credential and debug chains.
                const factory = require("@aws-lite/client/src/client-factory");
                const plugin = require("@aws-lite/s3").default;
                const patched = { ...plugin, methods: { ...plugin.methods, GetObject: { ...plugin.methods.GetObject, error: getError } } };
                return factory({ plugins: [patched], retries, keepAlive: false, debug: false }, { accessKeyId: accessKey, secretAccessKey: secretKey }, region);
            })();
            clients.set(key, client);
        }
        return client;
    }

    const endpoint = (bucket: string) => `${origin}/${encodeURIComponent(bucket)}`;
    async function regionFor(bucket: string): Promise<string> {
        if (config.region) return config.region;
        let pending = regions.get(bucket);
        if (!pending) {
            pending = (async () => {
                const client = await sdk(DEFAULT_REGION, 0);
                const result = await client.S3.GetBucketLocation({ Bucket: bucket, endpoint: endpoint(bucket) });
                const location = typeof result === "string" ? result : result?.LocationConstraint;
                return !location ? DEFAULT_REGION : location === "EU" ? "eu-west-1" : location;
            })();
            regions.set(bucket, pending);
            pending.catch(() => regions.delete(bucket));
        }
        return pending;
    }

    async function call(bucket: string, method: string, params: Record<string, unknown>, retries = 0): Promise<any> {
        const client = await sdk(await regionFor(bucket), retries);
        return client.S3[method]({ Bucket: bucket, endpoint: method === "PutObject" ? origin : endpoint(bucket), ...params });
    }

    return {
        statObject: async (bucket, key) => call(bucket, "HeadObject", { Key: objectKey(key) }),
        async getObject(bucket, key, signal) {
            const controller = new AbortController();
            let body: Readable | undefined;
            const abort = () => {
                controller.abort(signal?.reason);
                body?.destroy();
            };
            signal?.addEventListener("abort", abort, { once: true });
            if (signal?.aborted) abort();
            try {
                const response = await call(bucket, "GetObject", { Key: objectKey(key), streamResponsePayload: true, signal: controller.signal });
                body = response.Body as Readable;
                const stream = body;
                stream.once("close", () => {
                    signal?.removeEventListener("abort", abort);
                    if (!stream.readableEnded) controller.abort();
                });
                if (signal?.aborted) abort();
                return stream;
            } catch (error) {
                signal?.removeEventListener("abort", abort);
                controller.abort();
                throw error;
            }
        },
        async putObject(bucket, key, body, _size, metadata, signal) {
            const Key = objectKey(key);
            const metadataParams = metadata ? { Metadata: metadata } : {};
            const api: MultipartApi = {
                // Sign the buffered payload; keep aws-lite on its non-chunked PUT path.
                put: async (bytes, abortSignal) => writeResult(await call(bucket, "PutObject", { Key, Body: bytes, ApplyChecksum: true, MinChunkSize: Math.max(bytes.length, 8192), ...metadataParams, signal: abortSignal })),
                create: async abortSignal => (await call(bucket, "CreateMultipartUpload", { Key, ...metadataParams, signal: abortSignal })).UploadId,
                part: async (uploadId, partNumber, bytes, abortSignal) => {
                    const tag = (await call(bucket, "UploadPart", { Key, UploadId: uploadId, PartNumber: partNumber, Body: bytes, signal: abortSignal }, PART_RETRIES)).ETag;
                    return typeof tag === "string" && tag ? `"${tag.replace(/^"|"$/g, "")}"` : tag;
                },
                complete: async (uploadId, parts, abortSignal) => writeResult(await call(bucket, "CompleteMultipartUpload", { Key, UploadId: uploadId, MultipartUpload: { Parts: parts }, signal: abortSignal })),
                abort: async (uploadId, abortSignal) => { await call(bucket, "AbortMultipartUpload", { Key, UploadId: uploadId, signal: abortSignal }); }
            };
            return uploadMultipart(Buffer.isBuffer(body) ? Readable.from([body]) : body, api, signal);
        },
        async removeObject(bucket, key) { await call(bucket, "DeleteObject", { Key: objectKey(key) }); }
    };
}
