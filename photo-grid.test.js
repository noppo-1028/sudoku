import test from "node:test";
import assert from "node:assert/strict";
import { findGridLines, gridIntersections } from "./photo-grid.js";

function gridMask(curved, missingRow = -1) {
  // 格子線を数式で湾曲させ、実際の写真を保存せずに交点の正解を作る。
  const width = 1100;
  const pixels = new Uint8Array(width * width);
  for (let index = 0; index < 10; index++) {
    for (let coordinate = 100; coordinate <= 1000; coordinate++) {
      const curve = Math.sin(Math.PI * (coordinate - 100) / 900);
      const y = Math.round(100 + index * 100 - (curved ? 50 * curve * (1 - index / 12) : 0));
      const x = Math.round(100 + index * 100 + (curved ? 18 * curve : 0));
      for (let offset = -1; offset <= 1; offset++) {
        if (index !== missingRow) pixels[(y + offset) * width + coordinate] = 255;
        pixels[coordinate * width + x + offset] = 255;
      }
    }
  }
  return pixels;
}

test("湾曲した格子の交点を追跡し、マスの位置を補正できる", () => {
  for (const curved of [false, true]) {
    const lines = findGridLines(gridMask(curved), 1100, 1100);
    assert.ok(lines);
    const points = gridIntersections(lines);
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        const { x, y } = points[row][col];
        const expectedX = 100 + col * 100 + (curved ? 18 * Math.sin(Math.PI * (y - 100) / 900) : 0);
        const expectedY = 100 + row * 100 - (curved ? 50 * Math.sin(Math.PI * (x - 100) / 900) * (1 - row / 12) : 0);
        assert.ok(Math.abs(x - expectedX) < 4, `${row},${col}: x=${x}, expected ${expectedX}`);
        assert.ok(Math.abs(y - expectedY) < 4, `${row},${col}: y=${y}, expected ${expectedY}`);
      }
    }
  }
});

test("格子が見つからない画像では補正しない", () => {
  // 空画像だけでなく、線が一本欠けた盤面でも四隅による補正に戻す。
  assert.equal(findGridLines(new Uint8Array(1100 * 1100), 1100, 1100), null);
  assert.equal(findGridLines(gridMask(false, 4), 1100, 1100), null);
});
