// Dotted app versions ("1.10.0"), compared part by part as integers so that
// 1.10.0 is newer than 1.9.0. Missing parts count as 0; anything that isn't a
// number counts as 0 too, so a malformed version never blocks a user.
function parts(version) {
  return String(version || '')
    .split('.')
    .map((p) => {
      const n = parseInt(p, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

/** -1 when a < b, 1 when a > b, 0 when equal. */
export function compareVersions(a, b) {
  const pa = parts(a);
  const pb = parts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

export function isVersionBelow(current, minimum) {
  if (!current || !minimum) return false;
  return compareVersions(current, minimum) < 0;
}
