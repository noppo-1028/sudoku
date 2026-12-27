import { generatePuzzle } from "./sudoku.js";

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ result: generatePuzzle(data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
