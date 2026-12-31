import test from "node:test";
import assert from "node:assert/strict";
import { recognizeDigits, validCorners } from "./photo-ocr.js";

test("傾いた盤面の四隅を受け付け、交差・範囲外・狭すぎる範囲を拒否する", () => {
  const points = [{ x: 10, y: 20 }, { x: 180, y: 10 }, { x: 190, y: 180 }, { x: 20, y: 190 }];
  assert.equal(validCorners(points, 200, 200), true);
  assert.equal(validCorners([points[0], points[2], points[1], points[3]], 200, 200), false);
  assert.equal(validCorners([{ x: -1, y: 20 }, ...points.slice(1)], 200, 200), false);
  assert.equal(validCorners([{ x: NaN, y: 20 }, ...points.slice(1)], 200, 200), false);
  assert.equal(validCorners([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }], 200, 200), false);
});

test("大きな数字を検出し、途切れた数字だけを補修して進捗を報告する", async t => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });

  // 3マス分の輪郭を模擬し、通常・途切れ・大きな数字の切り出しを検証する。
  class Mat {
    static ones() { return new Mat(); }
    roi(rect) { return { rect, kind: this.kind, copyTo() {}, delete() {} }; }
    delete() {}
  }
  class MatVector {
    size() { return this.rect ? 1 : 0; }
    get() { return { rect: this.rect, delete() {} }; }
    delete() {}
  }
  const cv = {
    Mat, MatVector,
    Rect: class { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); } },
    Size: class {},
    imread: () => new Mat(),
    matFromArray: () => new Mat(),
    getPerspectiveTransform: () => new Mat(),
    warpPerspective() {}, cvtColor() {},
    adaptiveThreshold(_source, binary) { binary.kind = "original"; binary.data = []; },
    morphologyEx(_source, connected) { connected.kind = "repaired"; },
    bitwise_not(source, target) { target.kind = source.kind; },
    imshow(canvas, source) { canvas.kind = source.kind; },
    findContours(region, contours) {
      if (region.kind === "repaired" && region.rect.y < 20 && region.rect.x < 300) {
        contours.rect = { x: 10, y: 5, width: 20, height: region.rect.x >= 200 ? Math.min(70, region.rect.height) : 30 };
      } else if (region.kind === "original") {
        contours.rect = { x: 0, y: 0, width: 20, height: region.rect.x < 100 ? 30 : region.rect.x < 200 ? 12 : 70 };
      }
    },
    boundingRect: contour => contour.rect,
  };
  const pending = [];
  const samples = [];
  let terminated = false;
  globalThis.window = { Tesseract: { createWorker: async () => ({
    setParameters: async () => {},
    recognize: sample => {
      samples.push(sample);
      return new Promise(resolve => pending.push(resolve));
    },
    terminate: async () => { terminated = true; },
  }) } };
  globalThis.document = {
    baseURI: "http://localhost/",
    createElement: () => {
      const canvas = {
        getContext: () => ({ fillRect() {}, drawImage(source) { canvas.kind = source.kind; } }),
        toDataURL: () => canvas.kind,
      };
      return canvas;
    },
  };

  const reports = [];
  const reading = recognizeDigits(cv, {}, Array(4).fill({ x: 0, y: 0 }), (...args) => reports.push(args), () => {});
  await new Promise(setImmediate);
  assert.deepEqual(reports.filter(report => report.length === 3).map(report => report.slice(1)), [[0, 3]]);
  pending.shift()({ data: { text: "4" } });
  await new Promise(setImmediate);
  assert.deepEqual(reports.filter(report => report.length === 3).map(report => report.slice(1)), [[0, 3], [1, 3]]);
  pending.shift()({ data: { text: "5" } });
  await new Promise(setImmediate);
  assert.deepEqual(reports.filter(report => report.length === 3).map(report => report.slice(1)), [[0, 3], [1, 3], [2, 3]]);
  pending.shift()({ data: { text: "6" } });
  const values = await reading;
  assert.deepEqual(samples, ["original", "repaired", "original"]);
  assert.deepEqual(reports.filter(report => report.length === 3).map(report => report.slice(1)), [[0, 3], [1, 3], [2, 3], [3, 3]]);
  assert.deepEqual(values.slice(0, 3), [4, 5, 6]);
  assert.equal(terminated, true);
});
