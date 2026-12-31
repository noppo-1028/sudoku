// 台形補正後の盤面と余白の寸法は、画像切り出し側と共有する。
export const GRID_CELL_SIZE = 100;
export const GRID_SIZE = GRID_CELL_SIZE * 9;
export const GRID_PADDING = 100;
export const GRID_CANVAS_SIZE = GRID_SIZE + GRID_PADDING * 2;

const TRACE_STEP = 20;
const SEARCH_RADIUS = 70;
const MAX_SLOPE = 8;
const LINE_COUNT = 10;

function traceLine(pixels, width, vertical, index) {
  const base = GRID_PADDING + index * GRID_CELL_SIZE;
  const states = SEARCH_RADIUS * 2 + 1;
  const steps = GRID_SIZE / TRACE_STEP + 1;
  const paths = new Int16Array(states * steps);
  let previous = new Float32Array(states);
  let current = new Float32Array(states);

  for (let state = 0; state < states; state++) {
    previous[state] = -Math.abs(state - SEARCH_RADIUS) * 2;
  }

  // 各位置の黒い画素と線の滑らかさを得点化し、最も確からしい連続経路を探す。
  // 縦線・横線で走査方向を入れ替え、同じ動的計画法を利用する。
  for (let step = 0; step < steps; step++) {
    const along = GRID_PADDING + step * TRACE_STEP;
    for (let state = 0; state < states; state++) {
      const position = base + state - SEARCH_RADIUS;
      let evidence = 0;
      for (let across = -1; across <= 1; across++) {
        for (let offset = -10; offset <= 10; offset++) {
          const x = vertical ? position + across : along + offset;
          const y = vertical ? along + offset : position + across;
          if (pixels[y * width + x]) evidence++;
        }
      }
      let best = -Infinity;
      let bestState = state;
      for (let delta = -MAX_SLOPE; delta <= MAX_SLOPE; delta++) {
        const candidate = state + delta;
        if (candidate < 0 || candidate >= states) continue;
        const score = previous[candidate] - Math.abs(delta) * 2;
        if (score > best) {
          best = score;
          bestState = candidate;
        }
      }
      current[state] = best + evidence - Math.abs(state - SEARCH_RADIUS) * .02;
      paths[step * states + state] = bestState;
    }
    [previous, current] = [current, previous];
  }

  let state = 0;
  let best = -Infinity;
  for (let candidate = 0; candidate < states; candidate++) {
    const score = previous[candidate] - Math.abs(candidate - SEARCH_RADIUS) * 2;
    if (score > best) {
      best = score;
      state = candidate;
    }
  }
  const line = new Float32Array(steps);
  let supported = 0;
  // 保存した遷移を終点からたどり、実際に線として支持される区間の割合も確認する。
  for (let step = steps - 1; step >= 0; step--) {
    const along = GRID_PADDING + step * TRACE_STEP;
    const position = base + state - SEARCH_RADIUS;
    line[step] = position;
    let evidence = 0;
    for (let offset = -10; offset <= 10; offset++) {
      const x = vertical ? position : along + offset;
      const y = vertical ? along + offset : position;
      if (pixels[y * width + x]) evidence++;
    }
    if (evidence >= 8) supported++;
    state = paths[step * states + state];
  }
  return supported >= steps * .7 ? line : null;
}

export function findGridLines(pixels, width, height) {
  if (width !== GRID_CANVAS_SIZE || height !== width || pixels.length !== width * height) return null;
  const horizontal = [];
  const vertical = [];
  for (let index = 0; index < LINE_COUNT; index++) {
    const h = traceLine(pixels, width, false, index);
    const v = traceLine(pixels, width, true, index);
    if (!h || !v) return null;
    horizontal.push(h);
    vertical.push(v);
  }
  // 欠けた線や数字を格子と誤認した場合は、四隅だけの台形補正に戻す。
  for (const lines of [horizontal, vertical]) {
    for (let index = 1; index < lines.length; index++) {
      for (let step = 0; step < lines[index].length; step++) {
        const distance = lines[index][step] - lines[index - 1][step];
        if (distance < 55 || distance > 145) return null;
      }
    }
  }
  return { horizontal, vertical };
}

function interpolate(line, coordinate) {
  const index = Math.max(0, Math.min(line.length - 1, (coordinate - GRID_PADDING) / TRACE_STEP));
  const lower = Math.floor(index);
  const upper = Math.min(line.length - 1, lower + 1);
  return line[lower] + (line[upper] - line[lower]) * (index - lower);
}

export function gridIntersections({ horizontal, vertical }) {
  return horizontal.map((line, row) => vertical.map((column, col) => {
    let x = GRID_PADDING + col * GRID_CELL_SIZE;
    let y = GRID_PADDING + row * GRID_CELL_SIZE;
    // 縦線と横線の位置を交互に補間し、曲線同士の交点に近づける。
    for (let iteration = 0; iteration < 3; iteration++) {
      y = interpolate(line, x);
      x = interpolate(column, y);
    }
    return { x, y };
  }));
}
