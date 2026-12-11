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

// Mixed-orientation packing (Suku, 2026-12-11): one uniform tile
// height for the whole grid, each tile width follows that person's
// real aspect, rows packed tight with one even gap and centred as a
// block. No stretched full-width cells, so cards never sit far
// apart on one computer and bunched on another: the same count and
// stage always produce the same neat rectangle, leaving room for
// more people to shrink it evenly.
export interface MixedGridFit {
  cols: number;
  rows: number;
  tileHeight: number;
  totalWidth: number;
  totalHeight: number;
}

export function fitMixedGrid(
  aspects: number[],
  stageWidth: number,
  stageHeight: number,
  gap: number,
  isPhone = false,
): MixedGridFit {
  const list = (aspects.length ? aspects : [16 / 9]).map((a) => Math.max(0.55, Math.min(16 / 9, a || 16 / 9)));
  const n = list.length;
  const width = Math.max(160, stageWidth);
  const height = Math.max(160, stageHeight);
  let best: MixedGridFit | null = null;
  let bestScore = -1;
  for (let cols = 1; cols <= n; cols += 1) {
    const rows = Math.ceil(n / cols);
    let tileHeight = (height - gap * (rows - 1)) / rows;
    // Scale down until the widest row fits the stage width.
    // Gaps are fixed, so solve per row instead of scaling the row.
    for (let r = 0; r < rows; r += 1) {
      const rowAspects = list.slice(r * cols, (r + 1) * cols);
      const aspectSum = rowAspects.reduce((sum, a) => sum + a, 0);
      tileHeight = Math.min(tileHeight, (width - gap * (rowAspects.length - 1)) / aspectSum);
    }
    // Caps: one person is large, never the whole screen; with
    // others present no tile dominates the stage.
    const maxTileWidth = n === 1 ? (isPhone ? width : Math.min(width, 920)) : (isPhone ? width * 0.94 : Math.min(width, 640));
    const widestAspect = Math.max(...list);
    tileHeight = Math.min(tileHeight, maxTileWidth / widestAspect);
    if (n === 1) tileHeight = Math.min(tileHeight, height * (isPhone ? 0.8 : 0.88));
    if (n >= 2 && !isPhone) tileHeight = Math.min(tileHeight, height * 0.86);
    if (tileHeight <= 0) continue;
    let totalWidth = 0;
    for (let r = 0; r < rows; r += 1) {
      const rowAspects = list.slice(r * cols, (r + 1) * cols);
      totalWidth = Math.max(totalWidth, rowAspects.reduce((sum, a) => sum + a, 0) * tileHeight + gap * (rowAspects.length - 1));
    }
    const emptyCells = cols * rows - n;
    let score = tileHeight * (1 - emptyCells * 0.02);
    // Stage shape preference: landscape stages read wider than
    // tall, portrait stages taller than wide.
    if (width >= height && cols < rows) score *= 0.96;
    if (width < height && cols > rows + 1) score *= 0.96;
    // Portrait people on a portrait stage sit side by side.
    const avgAspect = list.reduce((a, b) => a + b, 0) / n;
    if (isPhone && width < height && avgAspect < 1 && n >= 2 && cols >= 2) score *= 1.06;
    if (score > bestScore) {
      bestScore = score;
      best = { cols, rows, tileHeight, totalWidth, totalHeight: rows * tileHeight + gap * (rows - 1) };
    }
  }
  return best || { cols: 1, rows: n, tileHeight: height / n, totalWidth: width, totalHeight: height };
}
