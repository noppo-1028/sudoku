import test from "node:test";
import assert from "node:assert/strict";
import { countSolutions, DIFFICULTIES, errorCells, generatePuzzle, isComplete } from "./sudoku.js";

test("各難易度の問題は一意に解け、空欄数が目安に近い", () => {
  for (const [difficulty, settings] of Object.entries(DIFFICULTIES)) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { puzzle, solution } = generatePuzzle(difficulty);
      const blanks = puzzle.filter(value => !value).length;
      assert.equal(countSolutions(puzzle), 1);
      assert.equal(countSolutions(solution), 1);
      assert.ok(puzzle.every((value, index) => !value || value === solution[index]));
      assert.ok(blanks <= settings.blanks && blanks >= settings.blanks - 4, `${difficulty}: ${blanks} blanks`);
    }
  }
});

test("重複した盤面は解を持たず、空の盤面には複数の解がある", () => {
  const invalid = Array(81).fill(0);
  invalid[0] = 4;
  invalid[1] = 4;
  assert.equal(countSolutions(invalid), 0);
  assert.equal(countSolutions(Array(81).fill(0)), 2);
});

test("写真から取り込んだ問題の一意解・解なし・複数解を区別できる", () => {
  const puzzle = [..."530070000600195000098000060800060003400803001700020006060000280000419005000080079"].map(Number);
  assert.equal(countSolutions(puzzle), 1);
  puzzle[2] = 1;
  assert.equal(countSolutions(puzzle), 0);
  assert.ok(countSolutions(Array(81).fill(0)) > 1);
});

test("後から入力した重複だけを表示し、解消すれば赤を解除する", () => {
  const game = { puzzle: Array(81).fill(0), values: Array(81).fill(0), order: Array(81).fill(0) };
  game.puzzle[0] = game.values[0] = 1;
  game.values[1] = 1;
  game.order[1] = 1;
  game.values[9] = 1;
  game.order[9] = 2;
  game.values[40] = 2;
  game.order[40] = 3;
  game.values[41] = 2;
  game.order[41] = 4;
  assert.deepEqual([...errorCells(game)], [1, 9, 41]);
  game.values[40] = 0;
  game.order[40] = 0;
  assert.deepEqual([...errorCells(game)], [1, 9]);
  game.values[1] = 0;
  assert.deepEqual([...errorCells(game)], [9]);
});

test("完成判定は全マスが正しく埋まった場合だけ成立する", () => {
  const { solution } = generatePuzzle("easy");
  const game = { puzzle: Array(81).fill(0), values: [...solution], order: Array.from({ length: 81 }, (_, i) => i + 1) };
  assert.equal(isComplete(game), true);
  game.values[0] = 0;
  assert.equal(isComplete(game), false);
  game.values[0] = game.values[1];
  assert.equal(isComplete(game), false);
});
