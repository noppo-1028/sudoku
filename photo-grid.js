const SIZE = 900;
const PADDING = 100;
const STEP = 20;
const SEARCH = 70;
const MAX_SLOPE = 8;

function traceLine(pixels, width, vertical, index) {
  const base = PADDING + index * 100;
  const states = SEARCH * 2 + 1;
  const steps = SIZE / STEP + 1;
  const paths = new Int16Array(states * steps);
  let previous = new Float32Array(states);
  let current = new Float32Array(states);

  for (let state = 0; state < states; state++) {
    previous[state] = -Math.abs(state - SEARCH) * 2;
  }

  for (let step = 0; step < steps; step++) {
    const along = PADDING + step * STEP;
    for (let state = 0; state < states; state++) {
      const position = base + state - SEARCH;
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
      current[state] = best + evidence - Math.abs(state - SEARCH) * .02;
      paths[step * states + state] = bestState;
    }
    [previous, current] = [current, previous];
  }

  let state = 0;
  let best = -Infinity;
  for (let candidate = 0; candidate < states; candidate++) {
    const score = previous[candidate] - Math.abs(candidate - SEARCH) * 2;
    if (score > best) {
      best = score;
      state = candidate;
    }
  }
  const line = new Float32Array(steps);
  let supported = 0;
  for (let step = steps - 1; step >= 0; step--) {
    const along = PADDING + step * STEP;
    const position = base + state - SEARCH;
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
  if (width !== SIZE + PADDING * 2 || height !== width || pixels.length !== width * height) return null;
  const horizontal = [];
  const vertical = [];
  for (let index = 0; index < 10; index++) {
    const h = traceLine(pixels, width, false, index);
    const v = traceLine(pixels, width, true, index);
    if (!h || !v) return null;
    horizontal.push(h);
    vertical.push(v);
  }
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
  const index = Math.max(0, Math.min(line.length - 1, (coordinate - PADDING) / STEP));
  const lower = Math.floor(index);
  const upper = Math.min(line.length - 1, lower + 1);
  return line[lower] + (line[upper] - line[lower]) * (index - lower);
}

export function gridIntersections({ horizontal, vertical }) {
  return horizontal.map((line, row) => vertical.map((column, col) => {
    let x = PADDING + col * 100;
    let y = PADDING + row * 100;
    for (let iteration = 0; iteration < 3; iteration++) {
      y = interpolate(line, x);
      x = interpolate(column, y);
    }
    return { x, y };
  }));
}
