/** One thing that changed between two versions. */
export type Change = { scene: number | null; option?: string; kind: "added" | "removed" | "line" | "scene" | "reel"; text: string; did?: string[]; from?: string; to?: string };
