// Fit-to-viewport meeting grid (Suku, 2026-12-11): every video card
// fits neatly inside the display, cards shrink as more people join,
// nobody is cut off and nothing overflows below the display.
//
// Given the tile count and the available stage area, choose the
// column count that makes each tile as large as possible while all
// rows fit the height. Tiles keep their own aspect inside their
// cell, so mixed portrait and landscape participants stay balanced.
export interface GridFit {
  cols: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  tileWidth: number;
  tileHeight: number;
}

export function fitGrid(
  count: number,
  stageWidth: number,
  stageHeight: number,
  gap: number,
  aspect = 16 / 9,
): GridFit {
  const n = Math.max(1, Math.floor(count));
  const width = Math.max(120, stageWidth);
  const height = Math.max(120, stageHeight);
  let best: GridFit | null = null;
  let bestScore = -1;
  for (let cols = 1; cols <= n; cols += 1) {
    const rows = Math.ceil(n / cols);
    const cellWidth = (width - gap * (cols - 1)) / cols;
    const cellHeight = (height - gap * (rows - 1)) / rows;
    if (cellWidth <= 0 || cellHeight <= 0) continue;
    const tileWidth = Math.min(cellWidth, cellHeight * aspect);
    const tileHeight = tileWidth / aspect;
    // Largest tile area wins; empty cells in the last row cost a
    // little, so near-ties prefer the neater rectangle.
    const emptyCells = cols * rows - n;
    const score = tileWidth * tileHeight * (1 - emptyCells * 0.01);
    if (score > bestScore) {
      bestScore = score;
      best = { cols, rows, cellWidth, cellHeight, tileWidth, tileHeight };
    }
  }
  return best || { cols: 1, rows: n, cellWidth: width, cellHeight: height / n, tileWidth: width, tileHeight: width / aspect };
}
