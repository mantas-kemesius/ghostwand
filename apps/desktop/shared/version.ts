/** Is a later than b? Only whole versions such as 1.4.0 count: a beta is never offered to everybody. */
export const newer = (a: unknown, b: unknown) => {
  const [x, y] = [a, b].map((v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v))?.slice(1).map(Number));
  if (!x || !y) return false;
  const k = x.findIndex((n, i) => n !== y[i]);
  return k >= 0 && x[k] > y[k];
};
