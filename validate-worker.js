import { countSolutions } from "./sudoku.js";

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ count: countSolutions(data) });
  } catch (error) {
    // 失敗時もワーカーを終了できるよう、呼び出し側にエラーを返す。
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
