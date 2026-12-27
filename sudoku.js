export const DIFFICULTIES = {
  easy: { label: "初級", blanks: 36 },
  medium: { label: "中級", blanks: 45 },
  hard: { label: "上級", blanks: 52 },
};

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
