import { Readable } from "stream";
import type { ManagerObjectWriteResult } from "./object-client";

const PART_SIZE = 8 * 1024 * 1024;
const MAX_PARTS = 10_000;
const CLEANUP_TIMEOUT_MS = 5_000;

export interface MultipartApi {
    put(body: Buffer, signal?: AbortSignal): Promise<ManagerObjectWriteResult>;
    create(signal?: AbortSignal): Promise<string>;
    part(uploadId: string, partNumber: number, body: Buffer, signal?: AbortSignal): Promise<string>;
    complete(uploadId: string, parts: ReadonlyArray<{ PartNumber: number; ETag: string }>, signal?: AbortSignal): Promise<ManagerObjectWriteResult>;
    abort(uploadId: string, signal?: AbortSignal): Promise<void>;
}

export async function uploadMultipart(source: Readable, api: MultipartApi, signal?: AbortSignal): Promise<ManagerObjectWriteResult> {
    const controller = new AbortController();
    let failure: unknown;
    let failed = false;
    let uploadId: string | undefined;
    const parts: { PartNumber: number; ETag: string }[] = [];

    const fail = (error: unknown) => {
        if (failed) return;
        failed = true;
        failure = error;
        controller.abort();
    };
    const onError = (error: Error) => fail(error);
    const onClose = () => {
        if (!source.readableEnded) fail(new Error("Upload source closed before end"));
    };
    const onAbort = () => {
        const error = new Error("Upload aborted");
        error.name = "AbortError";
        fail(signal?.reason ?? error);
        source.destroy();
    };
    const checkFailure = () => {
        if (failed) throw failure;
    };
    const checkResult = (result: ManagerObjectWriteResult) => {
        if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("Invalid object write acknowledgement");
        return result;
    };
    source.on("error", onError);
    source.on("close", onClose);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();

    const sendPart = async (body: Buffer) => {
        checkFailure();
        if (parts.length >= MAX_PARTS) throw new Error("Multipart upload exceeds 10000 parts");
        if (!uploadId) {
            // Record the ID even if the source fails while the create request is in flight.
            const id = await api.create(controller.signal);
            if (typeof id !== "string" || !id.trim()) throw new Error("Invalid multipart upload ID");
            uploadId = id;
            checkFailure();
        }
        const partNumber = parts.length + 1;
        const etag = await api.part(uploadId, partNumber, body, controller.signal);
        checkFailure();
        if (typeof etag !== "string" || !etag.trim()) throw new Error("Invalid multipart part ETag");
        parts.push({ PartNumber: partNumber, ETag: etag });
    };

    try {
        checkFailure();
        let buffer = Buffer.allocUnsafe(PART_SIZE);
        let length = 0;
        for await (const chunk of source) {
            checkFailure();
            if (!Buffer.isBuffer(chunk) && !(chunk instanceof Uint8Array)) throw new TypeError("Upload source must emit bytes");
            let offset = 0;
            while (offset < chunk.length) {
                const count = Math.min(PART_SIZE - length, chunk.length - offset);
                buffer.set(chunk.subarray(offset, offset + count), length);
                offset += count;
                length += count;
                if (length === PART_SIZE) {
                    await sendPart(buffer);
                    buffer = Buffer.allocUnsafe(PART_SIZE);
                    length = 0;
                }
            }
        }
        checkFailure();
        if (!uploadId) {
            const result = await api.put(buffer.subarray(0, length), controller.signal);
            checkFailure();
            return checkResult(result);
        }
        if (length) await sendPart(buffer.subarray(0, length));
        checkFailure();
        const result = await api.complete(uploadId, parts, controller.signal);
        checkFailure();
        return checkResult(result);
    } catch (error) {
        const primary = failed ? failure : error;
        controller.abort();
        if (!source.destroyed) source.destroy();
        if (uploadId) {
            const cleanup = new AbortController();
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                await Promise.race([
                    api.abort(uploadId, cleanup.signal),
                    new Promise<never>((_, reject) => {
                        timer = setTimeout(() => {
                            cleanup.abort();
                            reject(new Error("Multipart cleanup timed out"));
                        }, CLEANUP_TIMEOUT_MS);
                    })
                ]);
            } catch {
                // Cleanup is best effort, including NoSuchUpload after an ambiguous completion.
            } finally {
                if (timer) clearTimeout(timer);
            }
        }
        throw primary;
    } finally {
        source.removeListener("error", onError);
        source.removeListener("close", onClose);
        signal?.removeEventListener("abort", onAbort);
    }
}
