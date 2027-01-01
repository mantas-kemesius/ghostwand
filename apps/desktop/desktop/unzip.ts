import { inflateRawSync } from "node:zlib";
/** One file out of a zip, without needing a program for it: Windows has none called unzip, and not every Linux does. @param ends how its path ends */
export function unzip(zip: Buffer, ends: string) {
  const end = zip.lastIndexOf(Buffer.from("PK\u0005\u0006"));
  if (end < 0) throw new Error("not a zip file");
  for (let k = zip.readUInt16LE(end + 10), p = zip.readUInt32LE(end + 16); k--; ) {
    const how = zip.readUInt16LE(p + 10), size = zip.readUInt32LE(p + 20), n = zip.readUInt16LE(p + 28), name = zip.toString("utf8", p + 46, p + 46 + n), at = zip.readUInt32LE(p + 42);
    if (name === ends || name.endsWith(`/${ends}`)) { const from = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28), part = zip.subarray(from, from + size); return how ? inflateRawSync(part) : part; }
    p += 46 + n + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  throw new Error(`${ends} is not in it`);
}
