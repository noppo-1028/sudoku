export const DIFFICULTIES = {
  easy: { label: "初級", blanks: 36 },
  medium: { label: "中級", blanks: 45 },
  hard: { label: "上級", blanks: 52 },
  expert: { label: "超上級", blanks: 56 },
};

export const STAT_MODES = [...Object.keys(DIFFICULTIES), "photo", "manual"];

export function createStatistics() {
  return Object.fromEntries(STAT_MODES.map(mode => [mode, {
    count: 0, clearTimeMs: 0, minMs: null, maxMs: null, playTimeMs: 0,
  }]));
}

function validStatisticsEntry(entry) {
  if (!entry || !Number.isSafeInteger(entry.count) || entry.count < 0 ||
      !Number.isFinite(entry.clearTimeMs) || entry.clearTimeMs < 0 ||
      !Number.isFinite(entry.playTimeMs) || entry.playTimeMs < 0) return false;
  if (entry.count === 0) {
    return entry.minMs === null && entry.maxMs === null && entry.clearTimeMs === 0;
  }
  return Number.isFinite(entry.minMs) && entry.minMs >= 0 &&
    Number.isFinite(entry.maxMs) && entry.maxMs >= entry.minMs &&
    entry.clearTimeMs >= entry.minMs && entry.clearTimeMs >= entry.maxMs;
}

export function validStatistics(statistics) {
  return statistics && typeof statistics === "object" &&
    STAT_MODES.every(mode => validStatisticsEntry(statistics[mode]));
}

export function recordClear(statistics, game) {
  // 取り消し後の再クリアや再読み込みでは、同じゲームを重複集計しない。
  if (game.clearRecorded) return false;
  const entry = statistics[game.difficulty];
  entry.count++;
  entry.clearTimeMs += game.elapsedMs;
  entry.minMs = entry.minMs === null ? game.elapsedMs : Math.min(entry.minMs, game.elapsedMs);
  entry.maxMs = entry.maxMs === null ? game.elapsedMs : Math.max(entry.maxMs, game.elapsedMs);
  game.clearRecorded = true;
  return true;
}

// 行・列・ブロックで使用済みの数字は、数字をビット位置とする集合で管理する。
const ALL_DIGITS = 0b1111111110;

function shuffled(values) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function boxIndex(index) {
  return Math.floor(index / 27) * 3 + Math.floor((index % 9) / 3);
}

function masksFor(board) {
  const rows = Array(9).fill(0);
  const columns = Array(9).fill(0);
  const boxes = Array(9).fill(0);
  for (let i = 0; i < 81; i++) {
    const value = board[i];
    if (!value) continue;
    const row = Math.floor(i / 9);
    const column = i % 9;
    const box = boxIndex(i);
    const bit = 1 << value;
    if ((rows[row] | columns[column] | boxes[box]) & bit) return null;
    rows[row] |= bit;
    columns[column] |= bit;
    boxes[box] |= bit;
  }
  return { rows, columns, boxes };
}

export function countSolutions(input, limit = 2) {
  const board = [...input];
  const masks = masksFor(board);
  if (!masks) return 0;
  const { rows, columns, boxes } = masks;

  function search() {
    // 候補が最も少ない空きマスから探索し、矛盾を早く発見する。
    let bestIndex = -1;
    let bestMask = 0;
    let bestCount = 10;
    for (let i = 0; i < 81; i++) {
      if (board[i]) continue;
      const available = ALL_DIGITS & ~(rows[Math.floor(i / 9)] | columns[i % 9] | boxes[boxIndex(i)]);
      let count = 0;
      for (let bits = available; bits; bits &= bits - 1) count++;
      if (count < bestCount) {
        bestIndex = i;
        bestMask = available;
        bestCount = count;
        if (count <= 1) break;
      }
    }
    if (bestIndex === -1) return 1;
    if (bestCount === 0) return 0;
    const row = Math.floor(bestIndex / 9);
    const column = bestIndex % 9;
    const box = boxIndex(bestIndex);
    let found = 0;
    for (let digit = 1; digit <= 9 && found < limit; digit++) {
      const bit = 1 << digit;
      if (!(bestMask & bit)) continue;
      board[bestIndex] = digit;
      rows[row] |= bit;
      columns[column] |= bit;
      boxes[box] |= bit;
      found += search();
      board[bestIndex] = 0;
      rows[row] &= ~bit;
      columns[column] &= ~bit;
      boxes[box] &= ~bit;
    }
    return found;
  }

  return search();
}

function createSolution() {
  const bands = shuffled([0, 1, 2]);
  const stacks = shuffled([0, 1, 2]);
  const rows = bands.flatMap(band => shuffled([0, 1, 2]).map(row => band * 3 + row));
  const columns = stacks.flatMap(stack => shuffled([0, 1, 2]).map(column => stack * 3 + column));
  const digits = shuffled([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  return rows.flatMap(row => columns.map(column => digits[(row * 3 + Math.floor(row / 3) + column) % 9]));
}

export function generatePuzzle(difficulty) {
  const settings = DIFFICULTIES[difficulty];
  if (!settings) throw new Error("不明な難易度です。");

  let best = null;
  let bestBlanks = -1;
  for (let attempt = 0; attempt < 8; attempt++) {
    const solution = createSolution();
    const puzzle = [...solution];
    let blanks = 0;
    for (const index of shuffled(Array.from({ length: 81 }, (_, i) => i))) {
      const value = puzzle[index];
      puzzle[index] = 0;
      // 数字を消しても解が一つに定まる場合だけ、空欄として採用する。
      if (countSolutions(puzzle) === 1) blanks++;
      else puzzle[index] = value;
      if (blanks === settings.blanks) break;
    }
    if (blanks > bestBlanks) {
      best = { puzzle, solution };
      bestBlanks = blanks;
    }
    if (blanks === settings.blanks) break;
  }
  return best;
}

export function peers(a, b) {
  return a !== b && (
    Math.floor(a / 9) === Math.floor(b / 9) ||
    a % 9 === b % 9 ||
    boxIndex(a) === boxIndex(b)
  );
}

export function errorCells(game) {
  const errors = new Set();
  for (let i = 0; i < 81; i++) {
    if (!game.values[i] || game.puzzle[i]) continue;
    for (let j = 0; j < 81; j++) {
      if (game.values[i] !== game.values[j] || !peers(i, j)) continue;
      // 固定数字または先に入力した数字を基準とし、後から重複したマスだけを示す。
      if (game.puzzle[j] || game.order[j] < game.order[i]) {
        errors.add(i);
        break;
      }
    }
  }
  return errors;
}

export function isComplete(game) {
  return game.values.every(Boolean) && errorCells(game).size === 0;
}

export function createGame(difficulty, puzzle) {
  return {
    difficulty,
    puzzle: [...puzzle],
    values: [...puzzle],
    notes: Array(81).fill(0),
    order: Array(81).fill(0),
    sequence: 0,
    active: Math.max(0, puzzle.indexOf(0)),
    mode: "normal",
    history: [],
    elapsedMs: 0,
    checkpoint: null,
    clearRecorded: false,
  };
}

function recordCell(game, index) {
  // 元の値・メモ・入力順を一組で残し、モードを変えずに取り消せるようにする。
  game.history.push([index, game.values[index], game.notes[index], game.order[index]]);
}

export function enterDigit(game, digit, forceValue = false) {
  const index = game.active;
  if (game.puzzle[index] || (game.mode === "memo" && game.values[index] && !forceValue)) return false;
  recordCell(game, index);
  if (game.mode === "memo" && !forceValue) {
    game.notes[index] ^= 1 << (digit - 1);
  } else {
    game.values[index] = digit;
    game.order[index] = ++game.sequence;
  }
  return true;
}

export function clearCell(game) {
  const index = game.active;
  const hasValue = Boolean(game.values[index]);
  const hasNotes = Boolean(game.notes[index]);
  if (game.puzzle[index] || (game.mode === "memo" ? !hasValue && !hasNotes : !hasValue)) return false;
  recordCell(game, index);
  if (game.mode === "memo" && !hasValue) {
    game.notes[index] = 0;
  } else {
    game.values[index] = 0;
    game.order[index] = 0;
  }
  return true;
}

export function undoMove(game) {
  const previous = game.history.pop();
  if (!previous) return false;
  const [index, value, notes, order] = previous;
  game.values[index] = value;
  game.notes[index] = notes;
  game.order[index] = order;
  game.active = index;
  return true;
}

export function undoAll(game) {
  if (!game.history.length) return false;
  while (undoMove(game)) {}
  return true;
}

export function capturePosition(game) {
  // 配列を複製し、一時保存後の操作が保存済みの盤面や履歴に影響しないようにする。
  return {
    values: [...game.values],
    notes: [...game.notes],
    order: [...game.order],
    sequence: game.sequence,
    active: game.active,
    mode: game.mode,
    history: game.history.map(entry => [...entry]),
  };
}

export function applyPosition(game, position) {
  Object.assign(game, capturePosition(position));
}

export function formatElapsed(elapsedMs) {
  const seconds = Math.floor(elapsedMs / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  const twoDigits = value => String(value).padStart(2, "0");
  return hours ? `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(remainder)}` : `${twoDigits(minutes)}:${twoDigits(remainder)}`;
}
