import { findGridLines, gridIntersections } from "./photo-grid.js";

const OCR_CACHE = "sudoku-ocr-v1";
const OCR_ASSETS = [
  "./vendor/opencv.js",
  "./vendor/tesseract.min.js",
  "./vendor/worker.min.js",
  "./vendor/eng.traineddata.gz",
  "./vendor/core/tesseract-core.wasm.js",
  "./vendor/core/tesseract-core-simd.wasm.js",
  "./vendor/core/tesseract-core-lstm.wasm.js",
  "./vendor/core/tesseract-core-simd-lstm.wasm.js",
];

const scripts = new Map();
const CELL_MARGIN = 10;
const CELL_REGION_SIZE = 100 - CELL_MARGIN * 2;

function loadScript(path) {
  if (!scripts.has(path)) {
    const loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = path;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`認識プログラムを読み込めませんでした: ${path}`));
      document.head.append(script);
    }).catch(error => {
      scripts.delete(path);
      throw error;
    });
    scripts.set(path, loading);
  }
  return scripts.get(path);
}

export async function prepareOCR(progress, checkCancelled) {
  if (!("caches" in window) || !("serviceWorker" in navigator)) {
    throw new Error("このブラウザではオフライン用の認識データを準備できません。HTTPSまたはlocalhostでChromeをお使いください。");
  }
  const cache = await caches.open(OCR_CACHE);
  for (let i = 0; i < OCR_ASSETS.length; i++) {
    checkCancelled();
    const url = new URL(OCR_ASSETS[i], document.baseURI).href;
    if (!await cache.match(url)) {
      progress(`認識データを準備中（${i + 1}/${OCR_ASSETS.length}）。初回は通信が必要です。`);
      await cache.add(url);
    }
  }
  checkCancelled();
  progress("画像処理を準備しています…");
  await loadScript("./vendor/opencv.js");
  await loadScript("./vendor/tesseract.min.js");
  const cv = window.cv;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("画像処理の初期化がタイムアウトしました。")), 30000);
    cv.then(() => { clearTimeout(timer); resolve(); });
  });
  if (!cv?.Mat || !window.Tesseract) throw new Error("画像認識プログラムを初期化できませんでした。");
  checkCancelled();
  return { cv };
}

export async function drawPhoto(file, canvas) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    if (!image.width || !image.height) throw new Error("画像の大きさを取得できませんでした。");
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    image.close();
  }
}

function orderedCorners(points) {
  const sorted = [...points].sort((a, b) => a.y - b.y);
  const top = sorted.slice(0, 2).sort((a, b) => a.x - b.x);
  const bottom = sorted.slice(2).sort((a, b) => a.x - b.x);
  return [top[0], top[1], bottom[1], bottom[0]];
}

export function detectCorners(cv, canvas) {
  const source = cv.imread(canvas);
  const gray = new cv.Mat();
  const binary = new cv.Mat();
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  try {
    cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
    cv.adaptiveThreshold(gray, binary, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 8);
    cv.findContours(binary, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    let bestArea = canvas.width * canvas.height * 0.1;
    let best = null;
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      const polygon = new cv.Mat();
      try {
        const area = cv.contourArea(contour);
        if (area <= bestArea) continue;
        cv.approxPolyDP(contour, polygon, cv.arcLength(contour, true) * 0.025, true);
        if (polygon.rows !== 4 || !cv.isContourConvex(polygon)) continue;
        const points = [];
        for (let j = 0; j < 4; j++) points.push({ x: polygon.data32S[j * 2], y: polygon.data32S[j * 2 + 1] });
        const candidate = orderedCorners(points);
        if (!validCorners(candidate, canvas.width, canvas.height)) continue;
        bestArea = area;
        best = candidate;
      } finally {
        polygon.delete();
        contour.delete();
      }
    }
    return best;
  } finally {
    source.delete();
    gray.delete();
    binary.delete();
    contours.delete();
    hierarchy.delete();
  }
}

export function validCorners(points, width, height) {
  if (points.length !== 4 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.y < 0 || point.x > width || point.y > height)) return false;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i];
    const b = points[(i + 1) % 4];
    const c = points[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 0) return false;
    area += a.x * b.y - b.x * a.y;
  }
  return area > width * height * 0.04;
}

function largestContour(cv, region, minHeight) {
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  try {
    cv.findContours(region, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    let best = null;
    let bestSize = 0;
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      try {
        const rect = cv.boundingRect(contour);
        const size = rect.width * rect.height;
        if (rect.height >= minHeight && rect.width >= 2 && size > bestSize &&
            rect.height < CELL_REGION_SIZE - 2 && rect.width < CELL_REGION_SIZE - 2) {
          best = rect;
          bestSize = size;
        }
      } finally {
        contour.delete();
      }
    }
    return best;
  } finally {
    contours.delete();
    hierarchy.delete();
  }
}

function rectifyGrid(cv, warped, binary) {
  const rectified = new cv.Mat();
  try {
    const lines = findGridLines(binary.data, binary.cols, binary.rows);
    if (!lines) {
      const region = warped.roi(new cv.Rect(100, 100, 900, 900));
      try {
        region.copyTo(rectified);
      } finally {
        region.delete();
      }
      return rectified;
    }

    const mapX = new cv.Mat(900, 900, cv.CV_32FC1);
    const mapY = new cv.Mat(900, 900, cv.CV_32FC1);
    try {
      const points = gridIntersections(lines);
      const xValues = mapX.data32F;
      const yValues = mapY.data32F;
      for (let y = 0; y < 900; y++) {
        const row = Math.floor(y / 100);
        const v = (y % 100) / 100;
        for (let x = 0; x < 900; x++) {
          const col = Math.floor(x / 100);
          const u = (x % 100) / 100;
          const a = points[row][col];
          const b = points[row][col + 1];
          const c = points[row + 1][col];
          const d = points[row + 1][col + 1];
          const index = y * 900 + x;
          xValues[index] = (1 - v) * ((1 - u) * a.x + u * b.x) + v * ((1 - u) * c.x + u * d.x);
          yValues[index] = (1 - v) * ((1 - u) * a.y + u * b.y) + v * ((1 - u) * c.y + u * d.y);
        }
      }
      cv.remap(warped, rectified, mapX, mapY, cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar());
      return rectified;
    } finally {
      mapX.delete();
      mapY.delete();
    }
  } catch (error) {
    rectified.delete();
    throw error;
  }
}

function cellImages(cv, canvas, corners) {
  const source = cv.imread(canvas);
  const sourcePoints = cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap(point => [point.x, point.y]));
  // Keep the curved outer grid lines even when they extend beyond the selected corners.
  const targetPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [100, 100, 999, 100, 999, 999, 100, 999]);
  const transform = cv.getPerspectiveTransform(sourcePoints, targetPoints);
  const warped = new cv.Mat();
  const gray = new cv.Mat();
  const binary = new cv.Mat();
  let rectified = null;
  const connected = new cv.Mat();
  const inverted = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  try {
    cv.warpPerspective(source, warped, transform, new cv.Size(1100, 1100));
    cv.cvtColor(warped, gray, cv.COLOR_RGBA2GRAY);
    cv.adaptiveThreshold(gray, binary, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 9);
    rectified = rectifyGrid(cv, warped, binary);
    cv.cvtColor(rectified, gray, cv.COLOR_RGBA2GRAY);
    cv.adaptiveThreshold(gray, binary, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 9);
    cv.morphologyEx(binary, connected, cv.MORPH_CLOSE, kernel);
    cv.bitwise_not(binary, inverted);
    const binaryCanvas = document.createElement("canvas");
    cv.imshow(binaryCanvas, inverted);
    cv.bitwise_not(connected, inverted);
    const connectedCanvas = document.createElement("canvas");
    cv.imshow(connectedCanvas, inverted);
    const images = Array(81).fill(null);
    for (let index = 0; index < 81; index++) {
      const x = (index % 9) * 100 + CELL_MARGIN;
      const y = Math.floor(index / 9) * 100 + CELL_MARGIN;
      const region = connected.roi(new cv.Rect(x, y, CELL_REGION_SIZE, CELL_REGION_SIZE));
      try {
        const best = largestContour(cv, region, 15);
        if (!best) continue;
        const originalRegion = binary.roi(new cv.Rect(x + best.x, y + best.y, best.width, best.height));
        let original;
        try {
          original = largestContour(cv, originalRegion, 1);
        } finally {
          originalRegion.delete();
        }
        // Only repair the OCR image when the original digit is visibly fragmented.
        const fragmented = !original || original.width < best.width * .85 || original.height < best.height * .85;
        const sample = document.createElement("canvas");
        sample.width = sample.height = 128;
        const context = sample.getContext("2d");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, 128, 128);
        const scale = Math.min(75 / best.width, 88 / best.height);
        const width = best.width * scale;
        const height = best.height * scale;
        context.drawImage(fragmented ? connectedCanvas : binaryCanvas, x + best.x, y + best.y, best.width, best.height, (128 - width) / 2, (128 - height) / 2, width, height);
        images[index] = sample.toDataURL("image/png");
      } finally {
        region.delete();
      }
    }
    return images;
  } finally {
    source.delete();
    sourcePoints.delete();
    targetPoints.delete();
    transform.delete();
    warped.delete();
    gray.delete();
    binary.delete();
    if (rectified) rectified.delete();
    connected.delete();
    inverted.delete();
    kernel.delete();
  }
}

export async function recognizeDigits(cv, canvas, corners, progress, checkCancelled) {
  const images = cellImages(cv, canvas, corners);
  const total = images.filter(Boolean).length;
  if (!total) return Array(81).fill(0);
  progress("数字認識を準備しています…");
  const vendor = new URL("./vendor/", document.baseURI);
  const worker = await window.Tesseract.createWorker("eng", 1, {
    workerPath: new URL("worker.min.js", vendor).href,
    corePath: new URL("core", vendor).href,
    langPath: vendor.href.replace(/\/$/, ""),
    workerBlobURL: false,
    cacheMethod: "none",
  });
  try {
    checkCancelled();
    await worker.setParameters({ tessedit_char_whitelist: "123456789", tessedit_pageseg_mode: "13" });
    const result = Array(81).fill(0);
    let done = 0;
    progress(`数字を読み取り中（${done}/${total}）…`, done, total);
    for (let i = 0; i < images.length; i++) {
      if (!images[i]) continue;
      checkCancelled();
      const { data } = await worker.recognize(images[i]);
      checkCancelled();
      const digit = data.text.trim();
      if (/^[1-9]$/.test(digit)) result[i] = Number(digit);
      progress(`数字を読み取り中（${++done}/${total}）…`, done, total);
    }
    checkCancelled();
    return result;
  } finally {
    await worker.terminate();
  }
}
