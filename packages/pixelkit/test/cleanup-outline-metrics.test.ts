import { describe, expect, it } from "vitest";
import { addOuterOutline } from "../src/outer-outline.ts";
import { cleanupPixels } from "../src/pixel-cleanup.ts";
import { measureQuality } from "../src/quality-metrics.ts";
import { renderIndexed } from "../src/raster.ts";
import { indexed, paint, rowsOf, type Rgb } from "./test-images.ts";

// 0 = mid grey ground, 1 = a slightly lighter grey (noise), 2 = bright red (an intended accent), 3 = dark grey.
const COLOURS: Rgb[] = [[120, 120, 120], [132, 132, 132], [240, 30, 30], [50, 50, 50]];
const settings = { contrast: 0.1, maxClusterSize: 2 };

describe("cleanupPixels", () => {
  const noisy = indexed(
    ["000000000", "000000000", "002000000", "000000000", "000010000", "000000000", "000000110", "000000000", "000000000"],
    COLOURS,
  );

  it("recolours low-contrast lone pixels and tiny clusters, and keeps a high-contrast lone pixel", () => {
    const rows = rowsOf(cleanupPixels(noisy, settings), COLOURS);
    expect(rows[4]).toBe("000000000"); // the lone lighter-grey pixel is gone
    expect(rows[6]).toBe("000000000"); // so is the pair
    expect(rows[2]).toBe("002000000"); // the red accent stays
  });

  it("changes nothing more when run a second time", () => {
    const once = cleanupPixels(noisy, settings);
    expect(Array.from(cleanupPixels(once, settings).indices)).toEqual(Array.from(once.indices));
  });

  it("does not modify its input", () => {
    const before = Array.from(noisy.indices);
    cleanupPixels(noisy, settings);
    expect(Array.from(noisy.indices)).toEqual(before);
  });

  it("removes a speck detached from the subject", () => {
    const rows = Array.from({ length: 24 }, (_, y) => (y < 20 ? "0".repeat(20) + "...." : y === 22 ? ".00" + ".".repeat(21) : ".".repeat(24)));
    const out = rowsOf(cleanupPixels(indexed(rows, COLOURS), settings), COLOURS);
    expect(out[22]).toBe(".".repeat(24));
    expect(out[0]).toBe("0".repeat(20) + "....");
  });
});

describe("addOuterOutline", () => {
  const dot = indexed([".....", ".....", "..0..", ".....", "....."], COLOURS);

  it("draws the outline on the transparent pixels that touch the subject", () => {
    const out = addOuterOutline(dot, "#102030");
    expect(out.palette.size).toBe(dot.palette.size + 1);
    const ring = out.palette.size - 1;
    expect(Array.from(out.indices)).toEqual([
      -1, -1, -1, -1, -1,
      -1, -1, ring, -1, -1,
      -1, ring, dot.indices[12], ring, -1,
      -1, -1, ring, -1, -1,
      -1, -1, -1, -1, -1,
    ]);
    expect(Array.from(out.palette.rgb.subarray(ring * 3, ring * 3 + 3))).toEqual([0x10, 0x20, 0x30]);
  });

  it("reuses a palette colour equal to the outline colour", () => {
    const out = addOuterOutline(dot, "#323232"); // COLOURS[3]
    expect(out.palette.size).toBe(dot.palette.size);
  });

  it("rejects a colour that is not #rrggbb", () => {
    expect(() => addOuterOutline(dot, "black")).toThrow(TypeError);
  });
});

describe("measureQuality", () => {
  it("reports a flat block as one colour with no orphans or tiny clusters", () => {
    const m = measureQuality(paint(8, 8, () => [10, 200, 30]));
    expect(m).toMatchObject({ colours: 1, opaquePixels: 64, semiTransparent: 0, orphanPct: 0, tinyClusterPct: 0 });
    expect(m.clustersPer1000).toBeCloseTo(1000 / 64, 5);
  });

  it("counts every pixel of a checkerboard as a tiny cluster but not as an orphan", () => {
    const m = measureQuality(paint(8, 8, (x, y) => ((x + y) % 2 ? [0, 0, 0] : [255, 255, 255])));
    expect(m.tinyClusterPct).toBe(100);
    expect(m.orphanPct).toBe(0); // diagonal neighbours share the colour
    expect(m.colours).toBe(2);
  });

  it("counts a lone pixel as an orphan and reports semi-transparent pixels", () => {
    const image = renderIndexed(indexed(["0000", "0200", "0000", "0000"], COLOURS));
    expect(measureQuality(image).orphanPct).toBeCloseTo(100 / 16, 5);
    image.data[3] = 100;
    const m = measureQuality(image);
    expect(m.semiTransparent).toBe(1);
    expect(m.opaquePixels).toBe(15);
  });
});
