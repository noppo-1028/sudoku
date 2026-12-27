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

test("数字の進捗は認識が完了したマスだけを数える", async t => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });

  class Mat {
    roi(rect) { return { rect, delete() {} }; }
    delete() {}
  }
  class MatVector {
    size() { return this.count || 0; }
    get() { return { delete() {} }; }
    delete() {}
  }
  const cv = {
    Mat, MatVector,
    Rect: class { constructor(x, y) { this.x = x; this.y = y; } },
    Size: class {},
    imread: () => new Mat(),
    matFromArray: () => new Mat(),
    getPerspectiveTransform: () => new Mat(),
    warpPerspective() {}, cvtColor() {}, adaptiveThreshold() {}, bitwise_not() {}, imshow() {},
    findContours(region, contours) { contours.count = region.rect.y === 15 && region.rect.x < 200 ? 1 : 0; },
    boundingRect: () => ({ x: 10, y: 10, width: 20, height: 30 }),
  };
  const pending = [];
  let terminated = false;
  globalThis.window = { Tesseract: { createWorker: async () => ({
    setParameters: async () => {},
    recognize: () => new Promise(resolve => pending.push(resolve)),
    terminate: async () => { terminated = true; },
  }) } };
  globalThis.document = {
    baseURI: "http://localhost/",
    createElement: () => ({
      getContext: () => ({ fillRect() {}, drawImage() {} }),
      toDataURL: () => "data:image/png;base64,",
    }),
  };

  const reports = [];
  const reading = recognizeDigits(cv, {}, Array(4).fill({ x: 0, y: 0 }), (...args) => reports.push(args), () => {});
  await new Promise(setImmediate);
  assert.deepEqual(reports.filter(report => report.length === 3).map(report => report.slice(1)), [[0, 2]]);
  pending.shift()({ data: { text: "4" } });
  await new Promise(setImmediate);
  assert.deepEqual(reports.filter(report => report.length === 3).map(report => report.slice(1)), [[0, 2], [1, 2]]);
  pending.shift()({ data: { text: "5" } });
  const values = await reading;
  assert.deepEqual(reports.filter(report => report.length === 3).map(report => report.slice(1)), [[0, 2], [1, 2], [2, 2]]);
  assert.deepEqual(values.slice(0, 2), [4, 5]);
  assert.equal(terminated, true);
});
