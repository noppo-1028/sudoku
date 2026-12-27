import test from "node:test";
import assert from "node:assert/strict";
import { validCorners } from "./photo-ocr.js";

test("傾いた盤面の四隅を受け付け、交差・範囲外・狭すぎる範囲を拒否する", () => {
  const points = [{ x: 10, y: 20 }, { x: 180, y: 10 }, { x: 190, y: 180 }, { x: 20, y: 190 }];
  assert.equal(validCorners(points, 200, 200), true);
  assert.equal(validCorners([points[0], points[2], points[1], points[3]], 200, 200), false);
  assert.equal(validCorners([{ x: -1, y: 20 }, ...points.slice(1)], 200, 200), false);
  assert.equal(validCorners([{ x: NaN, y: 20 }, ...points.slice(1)], 200, 200), false);
  assert.equal(validCorners([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }], 200, 200), false);
});
