import { generatePuzzle } from "./sudoku.js";

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ result: generatePuzzle(data) });
  } catch (error) {
    // 呼び出し側で利用者に通知できるよう、例外をメッセージに変換する。
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
