type Version = [number, number, number];
export const parse = (v: unknown): Version | null => {
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v ?? ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
/** Is a later than b? False when either is not a plain version. */
export function newer(a: unknown, b: unknown): boolean {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  const k = x.findIndex((n, i) => n !== y[i]);
  return k >= 0 && x[k] > y[k];
}
