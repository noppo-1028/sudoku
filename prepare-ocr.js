import { copyFile, mkdir } from "node:fs/promises";

// オフライン配布に必要な認識データとライセンスを、依存パッケージから揃える。
await mkdir("vendor/core", { recursive: true });
await mkdir("vendor/licenses", { recursive: true });

const files = [
  ["node_modules/@techstark/opencv-js/dist/opencv.js", "vendor/opencv.js"],
  ["node_modules/@techstark/opencv-js/LICENSE", "vendor/licenses/opencv-LICENSE"],
  ["node_modules/tesseract.js/dist/tesseract.min.js", "vendor/tesseract.min.js"],
  ["node_modules/tesseract.js/dist/tesseract.min.js.LICENSE.txt", "vendor/tesseract.min.js.LICENSE.txt"],
  ["node_modules/tesseract.js/dist/worker.min.js", "vendor/worker.min.js"],
  ["node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt", "vendor/worker.min.js.LICENSE.txt"],
  ["node_modules/tesseract.js/LICENSE.md", "vendor/licenses/tesseract-LICENSE.md"],
  ["node_modules/tesseract.js-core/LICENSE", "vendor/licenses/tesseract-core-LICENSE"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "vendor/eng.traineddata.gz"],
  ["node_modules/@tesseract.js-data/eng/package.json", "vendor/licenses/eng-package.json"],
  ...["tesseract-core.wasm.js", "tesseract-core-simd.wasm.js", "tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"]
    .map(name => [`node_modules/tesseract.js-core/${name}`, `vendor/core/${name}`]),
];

for (const [source, destination] of files) await copyFile(source, destination);
console.log("OCR assets prepared in vendor/.");
