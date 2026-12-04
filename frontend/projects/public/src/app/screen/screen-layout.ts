/** Court boxes look best a little wider than tall (number, two names, event line). */
const BOX_ASPECT = 1.6;

/**
 * Columns for the court grid: the choice that gives each court the biggest box of a pleasant shape on a
 * screen of this shape (width / height of the grid area). Ties go to the layout with fewer empty boxes,
 * then fewer columns. E.g. 16 courts on a 16:9 TV -> 4 x 4; 6 courts -> 3 x 2; portrait screens get fewer
 * columns.
 */
export function gridColumns(courts: number, aspect: number): number {
  const n = Math.max(1, courts);
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9;
  let best = 1;
  let bestSize = -1;
  let bestEmpty = Infinity;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    // Grid area is a wide by 1 high; the largest BOX_ASPECT box that fits one cell.
    const size = Math.min(a / cols / BOX_ASPECT, 1 / rows);
    const empty = rows * cols - n;
    const better = size > bestSize + 1e-9 || (Math.abs(size - bestSize) <= 1e-9 && empty < bestEmpty);
    if (better) {
      best = cols;
      bestSize = size;
      bestEmpty = empty;
    }
  }
  return best;
}
