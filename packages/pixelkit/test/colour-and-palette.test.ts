import { describe, expect, it } from "vitest";
import { paletteToHex, parseHex } from "../src/hex-colours.ts";
import { nearestLab, oklabToSrgb, paletteFromRgb, srgbToOklab } from "../src/oklab-colour.ts";
import { orderedThreshold } from "../src/ordered-dither.ts";
import { quantizeOklab } from "../src/palette-quantizer-oklab.ts";
import { paint, type Rgb } from "./test-images.ts";

const FOUR: Rgb[] = [[200, 40, 40], [40, 60, 200], [240, 220, 90], [20, 20, 30]];
const fourFlat = paint(40, 40, (x, y) => FOUR[(x < 20 ? 0 : 1) + (y < 20 ? 0 : 2)]);
const gradient = paint(64, 64, (x, y) => [x * 4, y * 4, 128]);

describe("OKLab", () => {
  it("round-trips sRGB bytes", () => {
    const lab = [0, 0, 0];
    const rgb = [0, 0, 0];
    for (const c of [[0, 0, 0], [255, 255, 255], [255, 0, 0], [12, 200, 90], [30, 30, 240], [128, 128, 128]]) {
      srgbToOklab(c[0], c[1], c[2], lab, 0);
      oklabToSrgb(lab[0], lab[1], lab[2], rgb, 0);
      expect(rgb).toEqual(c);
    }
  });

  it("puts black at L 0 and white at L 1", () => {
    const lab = [0, 0, 0];
    srgbToOklab(0, 0, 0, lab, 0);
    expect(lab[0]).toBeCloseTo(0, 4);
    srgbToOklab(255, 255, 255, lab, 0);
    expect(lab[0]).toBeCloseTo(1, 3);
    expect(Math.abs(lab[1])).toBeLessThan(1e-3);
  });

  it("builds a palette without duplicates, dark to light", () => {
    const p = paletteFromRgb([255, 255, 255, 0, 0, 0, 255, 255, 255, 90, 90, 90]);
    expect(p.size).toBe(3);
    expect(Array.from(p.rgb)).toEqual([0, 0, 0, 90, 90, 90, 255, 255, 255]);
    expect(nearestLab(p, 1, 0, 0)).toBe(2);
  });

  it("keeps every entry in the given order when asked", () => {
    const p = paletteFromRgb([255, 255, 255, 0, 0, 0, 255, 255, 255], { keepOrder: true });
    expect(p.size).toBe(3);
    expect(Array.from(p.rgb)).toEqual([255, 255, 255, 0, 0, 0, 255, 255, 255]);
    expect(nearestLab(p, 1, 0, 0)).toBe(0); // ties go to the first of the duplicates
  });
});

describe("quantizeOklab", () => {
  it("finds the four colours of a four-colour image exactly", () => {
    const p = quantizeOklab(fourFlat, 4);
    expect(new Set(paletteToHex(p))).toEqual(new Set(FOUR.map((c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join(""))));
  });

  it("never returns more colours than asked, even when asked for more than exist", () => {
    expect(quantizeOklab(gradient, 16).size).toBeLessThanOrEqual(16);
    expect(quantizeOklab(fourFlat, 12).size).toBeLessThanOrEqual(4);
  });

  it("gives the same palette every time", () => {
    expect(Array.from(quantizeOklab(gradient, 24).rgb)).toEqual(Array.from(quantizeOklab(gradient, 24).rgb));
  });

  it("returns an empty palette for a fully transparent image", () => {
    expect(quantizeOklab(paint(8, 8, () => null), 8).size).toBe(0);
  });
});

describe("hex colours", () => {
  it("reads #rrggbb in any case, with or without #", () => {
    expect(parseHex("#1A2b3C")).toEqual([0x1a, 0x2b, 0x3c]);
    expect(parseHex("ff0000")).toEqual([255, 0, 0]);
  });

  it("rejects anything else", () => {
    for (const bad of ["#fff", "red", "#12345g", ""]) expect(() => parseHex(bad)).toThrow(TypeError);
  });

  it("writes a palette as lower-case #rrggbb", () => {
    expect(paletteToHex(paletteFromRgb([255, 0, 16, 0, 0, 0]))).toEqual(["#000000", "#ff0010"]);
  });
});

describe("orderedThreshold", () => {
  it("uses every level of the tile exactly once", () => {
    for (const [mode, n] of [["bayer-4", 4], ["bayer-8", 8]] as const) {
      const seen = new Set<number>();
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) seen.add(orderedThreshold(mode, x, y));
      expect(seen.size).toBe(n * n);
      expect(Math.min(...seen)).toBeGreaterThan(0);
      expect(Math.max(...seen)).toBeLessThan(1);
      expect(orderedThreshold(mode, n, n)).toBe(orderedThreshold(mode, 0, 0)); // the tile repeats
    }
  });
});
