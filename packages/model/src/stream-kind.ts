import { loadScramjetEntries } from "./scramjet-entries";

export type FrameworkStreamKind = "buffer" | "string" | "data" | "other";
export type FrameworkStreamClassifier = (value: unknown) => FrameworkStreamKind;

let classifier: Promise<FrameworkStreamClassifier> | undefined;

export function getFrameworkStreamClassifier(): Promise<FrameworkStreamClassifier> {
    if (!classifier) {
        classifier = loadScramjetEntries().then(entries => (value: unknown) => {
            if (entries.some(entry => value instanceof entry.BufferStream)) return "buffer";
            if (entries.some(entry => value instanceof entry.StringStream)) return "string";
            if (entries.some(entry => value instanceof entry.DataStream)) return "data";
            return "other";
        });
    }
    return classifier;
}
