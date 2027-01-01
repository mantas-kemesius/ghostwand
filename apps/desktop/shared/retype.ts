/**
 * Puts new words into text that is split over several styled pieces, so a coloured or animated word stays that way.
 * @param groups the words now, per piece. Every new word goes to the piece of the same word, or of the word before it.
 */
export function share(groups: string[][], words: string[]) {
  const old = groups.flatMap((g, i) => g.map((w) => ({ w, i }))), n = old.length, m = words.length;
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let a = n - 1; a >= 0; a--) for (let b = m - 1; b >= 0; b--) t[a][b] = old[a].w === words[b] ? t[a + 1][b + 1] + 1 : Math.max(t[a + 1][b], t[a][b + 1]);
  const out: string[][] = groups.map(() => []);
  let a = 0, at = old[0]?.i ?? 0;
  for (let b = 0; b < m;) {
    if (a < n && old[a].w === words[b]) { at = old[a++].i; out[at].push(words[b++]); }
    // One word swapped for another takes its place.
    else if (a < n && t[a + 1][b + 1] === t[a][b]) { at = old[a++].i; out[at].push(words[b++]); }
    else if (a < n && t[a + 1][b] >= t[a][b + 1]) a++;
    else out[at].push(words[b++]);
  }
  return out;
}
