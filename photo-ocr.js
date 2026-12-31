import {
  GRID_CELL_SIZE, GRID_SIZE, GRID_PADDING, GRID_CANVAS_SIZE,
  findGridLines, gridIntersections,
} from "./photo-grid.js";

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
const CELL_REGION_SIZE = GRID_CELL_SIZE - CELL_MARGIN * 2;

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
  // 大容量の認識データは通常のアプリ本体と別に保存し、初回以降はオフラインで使う。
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
  // 隣り合う辺の外積で凸性と頂点順を確認し、交差した四角形を除外する。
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
        // 小さな汚れとマスの大部分を占める枠線を除き、最大の数字候補を選ぶ。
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

function thresholdImage(cv, source, gray, binary) {
  cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY);
  cv.adaptiveThreshold(gray, binary, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 9);
}

function rectifyGrid(cv, warped, binary) {
  const rectified = new cv.Mat();
  try {
    const lines = findGridLines(binary.data, binary.cols, binary.rows);
    if (!lines) {
      // 格子を確実に追えないときは、四隅による台形補正の結果をそのまま使う。
      const region = warped.roi(new cv.Rect(GRID_PADDING, GRID_PADDING, GRID_SIZE, GRID_SIZE));
      try {
        region.copyTo(rectified);
      } finally {
        region.delete();
      }
      return rectified;
    }

    const mapX = new cv.Mat(GRID_SIZE, GRID_SIZE, cv.CV_32FC1);
    const mapY = new cv.Mat(GRID_SIZE, GRID_SIZE, cv.CV_32FC1);
    try {
      const points = gridIntersections(lines);
      const xValues = mapX.data32F;
      const yValues = mapY.data32F;
      // 各マスの四隅から元画像上の位置を双線形補間し、曲がった格子を正方形に戻す。
      for (let y = 0; y < GRID_SIZE; y++) {
        const row = Math.floor(y / GRID_CELL_SIZE);
        const v = (y % GRID_CELL_SIZE) / GRID_CELL_SIZE;
        for (let x = 0; x < GRID_SIZE; x++) {
          const col = Math.floor(x / GRID_CELL_SIZE);
          const u = (x % GRID_CELL_SIZE) / GRID_CELL_SIZE;
          const a = points[row][col];
          const b = points[row][col + 1];
          const c = points[row + 1][col];
          const d = points[row + 1][col + 1];
          const index = y * GRID_SIZE + x;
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
  // 湾曲した外枠が選択した四隅の外に膨らんでも追跡できるよう、周囲に余白を残す。
  const end = GRID_PADDING + GRID_SIZE - 1;
  const targetPoints = cv.matFromArray(4, 1, cv.CV_32FC2, [
    GRID_PADDING, GRID_PADDING, end, GRID_PADDING, end, end, GRID_PADDING, end,
  ]);
  const transform = cv.getPerspectiveTransform(sourcePoints, targetPoints);
  const warped = new cv.Mat();
  const gray = new cv.Mat();
  const binary = new cv.Mat();
  let rectified = null;
  const connected = new cv.Mat();
  const inverted = new cv.Mat();
  const kernel = cv.Mat.ones(3, 3, cv.CV_8U);
  try {
    cv.warpPerspective(source, warped, transform, new cv.Size(GRID_CANVAS_SIZE, GRID_CANVAS_SIZE));
    thresholdImage(cv, warped, gray, binary);
    rectified = rectifyGrid(cv, warped, binary);
    thresholdImage(cv, rectified, gray, binary);
    // 細い途切れを接続した輪郭で候補を探し、元画像と補修画像の両方を残す。
    cv.morphologyEx(binary, connected, cv.MORPH_CLOSE, kernel);
    cv.bitwise_not(binary, inverted);
    const binaryCanvas = document.createElement("canvas");
    cv.imshow(binaryCanvas, inverted);
    cv.bitwise_not(connected, inverted);
    const connectedCanvas = document.createElement("canvas");
    cv.imshow(connectedCanvas, inverted);
    const images = Array(81).fill(null);
    for (let index = 0; index < 81; index++) {
      const x = (index % 9) * GRID_CELL_SIZE + CELL_MARGIN;
      const y = Math.floor(index / 9) * GRID_CELL_SIZE + CELL_MARGIN;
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
        // 輪郭が分断された場合だけ補修画像を使い、正常な数字の細部は残す。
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
    // OpenCV.js の Mat は WebAssembly の領域を使うため、明示的に解放する。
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
