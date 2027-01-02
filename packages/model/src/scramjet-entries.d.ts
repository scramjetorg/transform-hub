type ScramjetEntry = typeof import("scramjet");
export function loadScramjetEntries(): Promise<[ScramjetEntry] | [ScramjetEntry, ScramjetEntry]>;
