import test from "node:test";
import assert from "node:assert/strict";
import {
  countSolutions, DIFFICULTIES, createStatistics, validStatistics, recordClear,
  errorCells, generatePuzzle, isComplete, createGame, enterDigit, clearCell,
  undoMove, undoAll, capturePosition, applyPosition, formatElapsed,
} from "./sudoku.js";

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

test("数字とメモの入力・削除を順に取り消し、モードは維持する", () => {
  const puzzle = Array(81).fill(0);
  puzzle[0] = 9;
  const game = createGame("easy", puzzle);
  game.active = 0;
  assert.equal(enterDigit(game, 1), false);
  assert.equal(clearCell(game), false);
  assert.equal(game.history.length, 0);

  game.active = 1;
  game.mode = "memo";
  enterDigit(game, 2);
  enterDigit(game, 5);
  game.mode = "normal";
  enterDigit(game, 3);
  game.mode = "memo";
  assert.equal(enterDigit(game, 6), false);
  clearCell(game);
  assert.equal(game.values[1], 0);
  assert.equal(game.notes[1], 0b10010);
  game.active = 2;
  assert.equal(undoMove(game), true);
  assert.equal(game.active, 1);
  assert.equal(game.mode, "memo");
  assert.equal(game.notes[1], 0b10010);
  assert.equal(game.values[1], 3);
  undoMove(game);
  assert.equal(game.values[1], 0);
  assert.equal(game.notes[1], 0b10010);
  undoMove(game);
  assert.equal(game.notes[1], 0b10);
  undoMove(game);
  assert.equal(game.notes[1], 0);
  assert.equal(undoMove(game), false);
  assert.equal(clearCell(game), false);
  game.mode = "normal";
  enterDigit(game, 7);
  clearCell(game);
  assert.equal(game.values[1], 0);
  undoMove(game);
  assert.equal(game.values[1], 7);
  undoMove(game);
  assert.equal(game.values[1], 0);
});

test("メモモードでは長押し数字を上書き・削除でき、取り消しで値とメモを復元する", () => {
  const game = createGame("easy", Array(81).fill(0));
  game.mode = "memo";
  enterDigit(game, 2);
  assert.equal(enterDigit(game, 7, true), true);
  assert.equal(enterDigit(game, 5, true), true);
  assert.equal(game.mode, "memo");
  assert.equal(game.values[0], 5);
  assert.equal(game.notes[0], 0b10);
  assert.equal(undoMove(game), true);
  assert.equal(game.values[0], 7);
  assert.equal(undoMove(game), true);
  assert.equal(game.values[0], 0);
  assert.equal(game.notes[0], 0b10);
  assert.equal(enterDigit(game, 7, true), true);
  assert.equal(clearCell(game), true);
  assert.equal(game.values[0], 0);
  assert.equal(game.notes[0], 0b10);
  assert.equal(undoMove(game), true);
  assert.equal(game.values[0], 7);
  assert.equal(game.notes[0], 0b10);
  assert.equal(clearCell(game), true);
  assert.equal(game.values[0], 0);
  assert.equal(game.notes[0], 0b10);
  game.active = 1;
  assert.equal(enterDigit(game, 4, true), true);
  assert.equal(clearCell(game), true);
  assert.equal(game.values[1], 0);
  assert.equal(game.order[1], 0);
  assert.equal(undoMove(game), true);
  assert.equal(game.values[1], 4);
  assert.equal(game.mode, "memo");
  assert.equal(game.notes[0], 0b10);
});

test("取り消しでは入力順を復元し、重複エラー表示を元に戻す", () => {
  const game = createGame("easy", Array(81).fill(0));
  enterDigit(game, 4);
  game.active = 1;
  enterDigit(game, 4);
  assert.deepEqual([...errorCells(game)], [1]);
  game.active = 0;
  enterDigit(game, 4);
  assert.deepEqual([...errorCells(game)], [0]);
  undoMove(game);
  assert.deepEqual([...errorCells(game)], [1]);
  undoMove(game);
  assert.deepEqual([...errorCells(game)], []);
});

test("履歴をまとめて取り消しても一時保存と現在のモードは残る", () => {
  const puzzle = Array(81).fill(0);
  puzzle[0] = 9;
  const game = createGame("easy", puzzle);
  enterDigit(game, 4);
  game.checkpoint = capturePosition(game);
  game.active = 2;
  game.mode = "memo";
  enterDigit(game, 5);
  assert.equal(undoAll(game), true);
  assert.deepEqual(game.values, puzzle);
  assert.ok(game.notes.every(note => note === 0));
  assert.equal(game.history.length, 0);
  assert.equal(game.active, 1);
  assert.equal(game.mode, "memo");
  assert.equal(game.checkpoint.values[1], 4);
  assert.equal(undoAll(game), false);
});

test("一時保存は盤面と履歴の独立したコピーで、経過時間を戻さず復元できる", () => {
  const game = createGame("easy", Array(81).fill(0));
  game.mode = "memo";
  enterDigit(game, 2);
  game.active = 1;
  game.mode = "normal";
  enterDigit(game, 5);
  game.active = 0;
  game.mode = "memo";
  const saved = capturePosition(game);
  const expected = structuredClone(saved);

  undoMove(game);
  game.active = 2;
  enterDigit(game, 8);
  game.elapsedMs = 42_000;
  assert.deepEqual(saved, expected);

  applyPosition(game, saved);
  assert.deepEqual(capturePosition(game), expected);
  assert.equal(game.elapsedMs, 42_000);
  undoMove(game);
  assert.deepEqual(saved, expected);
});

test("経過時間を分・秒と時間・分・秒で表示する", () => {
  assert.equal(formatElapsed(0), "00:00");
  assert.equal(formatElapsed(3_599_999), "59:59");
  assert.equal(formatElapsed(3_600_000), "01:00:00");
  assert.equal(formatElapsed(360_000_000), "100:00:00");
});

test("クリア記録はモードごとに集計し、同じゲームの再クリアを数えない", () => {
  const statistics = createStatistics();
  const first = createGame("expert", Array(81).fill(0));
  first.elapsedMs = 120_000;
  assert.equal(recordClear(statistics, first), true);
  first.elapsedMs = 300_000;
  assert.equal(recordClear(statistics, first), false);

  const second = createGame("expert", Array(81).fill(0));
  second.elapsedMs = 60_000;
  recordClear(statistics, second);
  const photo = createGame("photo", Array(81).fill(0));
  photo.elapsedMs = 180_000;
  recordClear(statistics, photo);
  const manual = createGame("manual", Array(81).fill(0));
  manual.elapsedMs = 0;
  recordClear(statistics, manual);

  assert.deepEqual(statistics.expert, { count: 2, clearTimeMs: 180_000, minMs: 60_000, maxMs: 120_000, playTimeMs: 0 });
  assert.equal(statistics.photo.count, 1);
  assert.equal(statistics.manual.minMs, 0);
  assert.equal(validStatistics(JSON.parse(JSON.stringify(statistics))), true);
  statistics.expert.minMs = -1;
  assert.equal(validStatistics(statistics), false);
});

test("写真から取り込んだ新しいゲームも入力を最初の盤面まで戻せる", () => {
  const puzzle = Array(81).fill(0);
  puzzle[0] = 5;
  const game = createGame("photo", puzzle);
  enterDigit(game, 3);
  assert.equal(undoMove(game), true);
  assert.deepEqual(game.values, puzzle);
  assert.equal(game.history.length, 0);
  assert.equal(game.elapsedMs, 0);
});

test("手入力した問題の数字は固定され、空欄は入力・取り消しできる", () => {
  const puzzle = Array(81).fill(0);
  puzzle[0] = 5;
  const game = createGame("manual", puzzle);
  game.active = 0;
  assert.equal(enterDigit(game, 3), false);
  assert.equal(clearCell(game), false);
  game.active = 1;
  assert.equal(enterDigit(game, 3), true);
  assert.equal(undoMove(game), true);
  assert.deepEqual(game.values, puzzle);
});
