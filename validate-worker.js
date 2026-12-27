import { countSolutions } from "./sudoku.js";

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ count: countSolutions(data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
