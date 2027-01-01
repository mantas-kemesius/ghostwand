import type { Size } from "./types.ts";

export const SIZES: Record<Size, { name: string; ratio: string; w: number; h: number }> = {
  square: { name: "Square", ratio: "1:1", w: 1080, h: 1080 },
  portrait: { name: "Feed", ratio: "4:5", w: 1080, h: 1350 },
  story: { name: "Story", ratio: "9:16", w: 1080, h: 1920 },
  wide: { name: "Wide", ratio: "16:9", w: 1920, h: 1080 },
};
