// Tests of the downsampling methods that only the benchmark has. The package's own steps (framing, palette
// vote, cleanup, outline, metrics) are tested in packages/pixelkit/test.

import { describe, expect, it } from "vitest";
import { downsamplePaletteVote, paletteFromRgb } from "@techbypixel/pixelkit";
import { gridOf, paint, pixel, type Rgb } from "../../../packages/pixelkit/test/test-images.ts";
import { downsampleBox, downsampleDpid } from "../src/lib/downsample-average.ts";
import { downsampleContrastPick } from "../src/lib/downsample-contrast-pick.ts";
import { downsampleKCentroid } from "../src/lib/downsample-k-centroid.ts";
import { downsampleCellMedian, downsampleNearest } from "../src/lib/downsample-point-and-median.ts";
import { expandOutlines } from "../src/lib/outline-expansion-prepass.ts";

const RED: Rgb = [210, 40, 40];
const BLUE: Rgb = [40, 60, 210];
const WHITE: Rgb = [245, 245, 245];
const DARK: Rgb = [25, 20, 35];

describe("an edge that falls inside a cell", () => {
  // 4×1 cells of 4 pixels; red up to x = 4, blue from x = 5: cell 1 holds one red column and three blue ones.
  const grid = gridOf(4, 1, 4, (x) => (x < 5 ? RED : BLUE));

  it("stays crisp with the methods that choose a colour", () => {
    expect(pixel(downsampleNearest(grid), 1, 0)).toEqual([...BLUE, 255]);
    expect(pixel(downsampleCellMedian(grid), 1, 0)).toEqual([...BLUE, 255]);
    const centroid = pixel(downsampleKCentroid(grid, 2), 1, 0);
    for (let k = 0; k < 3; k++) expect(Math.abs(centroid[k] - BLUE[k])).toBeLessThanOrEqual(1);
  });

  it("is blended by the averaging methods", () => {
    for (const linear of [false, true]) {
      const mixed = pixel(downsampleBox(grid, linear), 1, 0);
      expect(mixed[0]).toBeGreaterThan(BLUE[0] + 20);
      expect(mixed[0]).toBeLessThan(RED[0] - 20);
    }
  });
});

describe("DPID", () => {
  // Each cell is dark with one bright pixel.
  const grid = gridOf(3, 3, 4, (x, y) => (x % 4 === 1 && y % 4 === 2 ? WHITE : DARK));

  it("equals the linear box mean when the power is 0", () => {
    const box = downsampleBox(grid, true);
    const dpid = downsampleDpid(grid, 0);
    for (let i = 0; i < box.data.length; i++) expect(Math.abs(box.data[i] - dpid.data[i])).toBeLessThanOrEqual(1);
  });

  it("lets a small bright detail count for more as the power rises", () => {
    expect(pixel(downsampleDpid(grid, 1), 1, 1)[0]).toBeGreaterThan(pixel(downsampleDpid(grid, 0), 1, 1)[0] + 10);
  });
});

describe("outline expansion before a vote", () => {
  // 6×6 cells of 8 pixels on white; a dark line covers x = 19 and 20, inside cell column 2.
  const grid = gridOf(6, 6, 8, (x) => (x === 19 || x === 20 ? DARK : WHITE));
  const palette = paletteFromRgb([...DARK, ...WHITE]);

  it("keeps a line a quarter of a cell wide that a plain vote drops", () => {
    expect(Array.from(downsamplePaletteVote(grid, palette).indices).includes(0)).toBe(false);
    const expanded = { ...grid, analysis: expandOutlines(grid.analysis, grid.factor, 1) };
    const out = downsamplePaletteVote(expanded, palette);
    for (let j = 0; j < 6; j++) expect(out.indices[j * 6 + 2]).toBe(0);
    expect(out.indices[0]).not.toBe(0);
  });

  it("leaves a flat image untouched", () => {
    const flat = paint(32, 32, () => RED);
    expect(Array.from(expandOutlines(flat, 8, 1).data)).toEqual(Array.from(flat.data));
  });
});

describe("contrast pick", () => {
  it("takes the dark extreme of a mostly dark cell and the bright extreme of a mostly bright one", () => {
    // One straggler, nine pixels of the majority colour, six of a close shade on the straggler's side.
    const mostlyDark = gridOf(1, 1, 4, (x, y) => (x === 0 && y === 0 ? WHITE : y * 4 + x < 10 ? DARK : [40, 35, 50]));
    const mostlyBright = gridOf(1, 1, 4, (x, y) => (x === 0 && y === 0 ? DARK : y * 4 + x < 10 ? WHITE : [225, 225, 230]));
    expect(pixel(downsampleContrastPick(mostlyDark), 0, 0)[0]).toBeLessThan(40);
    expect(pixel(downsampleContrastPick(mostlyBright), 0, 0)[0]).toBeGreaterThan(235);
  });

  it("keeps the centre sample of a balanced cell instead of jumping to an extreme", () => {
    const ramp = gridOf(1, 1, 4, (x) => [60 + x * 40, 60 + x * 40, 60 + x * 40]);
    expect(pixel(downsampleContrastPick(ramp), 0, 0)[0]).toBe(140);
    const darkLeft = gridOf(1, 1, 4, (x) => (x < 2 ? [40, 40, 40] : [200, 200, 200]));
    const darkRight = gridOf(1, 1, 4, (x) => (x < 2 ? [200, 200, 200] : [40, 40, 40]));
    expect(pixel(downsampleContrastPick(darkLeft), 0, 0)[0]).toBe(200);
    expect(pixel(downsampleContrastPick(darkRight), 0, 0)[0]).toBe(40);
  });
});
