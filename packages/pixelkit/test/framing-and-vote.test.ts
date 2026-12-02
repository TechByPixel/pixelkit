import { describe, expect, it } from "vitest";
import { downsamplePaletteVote } from "../src/downsample-palette-vote.ts";
import { paletteFromRgb } from "../src/oklab-colour.ts";
import { frameSubject } from "../src/subject-framing.ts";
import { gridOf, paint, pixel, type Rgb } from "./test-images.ts";

const RED: Rgb = [210, 40, 40];
const BLUE: Rgb = [40, 60, 210];
const WHITE: Rgb = [245, 245, 245];
const DARK: Rgb = [25, 20, 35];
const rgbOf = (palette: { rgb: Uint8Array }, j: number) => Array.from(palette.rgb.subarray(j * 3, j * 3 + 3));

describe("frameSubject", () => {
  // A 40×60 opaque block inside a 64×80 transparent image.
  const source = paint(64, 80, (x, y) => (x >= 10 && x < 50 && y >= 12 && y < 72 ? RED : null));

  it("sizes the frame from the subject and lowers the factor for a small source", () => {
    const framed = frameSubject(source, { targetHeight: 34, analysisFactor: 8 });
    expect(framed.outHeight).toBe(34);
    expect(framed.outWidth).toBe(24); // 40 × 30 / 60 = 20 inner, plus the 2-pixel margin on both sides
    expect(framed.factor).toBe(2); // 60 source rows for 30 output rows
    expect(framed.analysis.width).toBe(48);
    expect(framed.analysis.height).toBe(68);
  });

  it("keeps the subject's colour and leaves the margin transparent", () => {
    const framed = frameSubject(source, { targetHeight: 34, analysisFactor: 8 });
    expect(pixel(framed.analysis, 24, 34)).toEqual([...RED, 255]);
    expect(pixel(framed.analysis, 1, 1)[3]).toBe(0);
    expect(pixel(framed.analysis, 4, 4)).toEqual([...RED, 255]); // first pixel inside the margin
  });

  it("enlarges a source smaller than the frame with factor 1", () => {
    const framed = frameSubject(paint(4, 6, () => BLUE), { targetHeight: 16, analysisFactor: 8 });
    expect(framed.factor).toBe(1);
    expect([framed.outWidth, framed.outHeight]).toEqual([12, 16]);
    expect(pixel(framed.analysis, 6, 8)).toEqual([...BLUE, 255]);
  });
});

describe("downsamplePaletteVote", () => {
  const noDither = { dither: null };

  it("keeps an edge inside a cell crisp, with no in-between colour", () => {
    // 4×1 cells of 4 pixels; red up to x = 4, blue from x = 5: cell 1 holds one red column and three blue ones.
    const grid = gridOf(4, 1, 4, (x) => (x < 5 ? RED : BLUE));
    const palette = paletteFromRgb([...RED, ...BLUE]);
    const vote = downsamplePaletteVote(grid, palette, noDither);
    expect(rgbOf(palette, vote.indices[1])).toEqual(BLUE);
    expect(new Set(vote.indices).size).toBe(2);
  });

  it("drops a dark line a quarter of a cell wide (the known limit of voting)", () => {
    const grid = gridOf(6, 6, 8, (x) => (x === 19 || x === 20 ? DARK : WHITE));
    const out = downsamplePaletteVote(grid, paletteFromRgb([...DARK, ...WHITE]), noDither);
    expect(Array.from(out.indices).includes(0)).toBe(false);
  });

  it("matches in RGB when asked, which can pick a different colour than OKLab", () => {
    // A strong green sits closer to mid grey in RGB, but closer to yellow in OKLab.
    const grid = gridOf(1, 1, 4, () => [0, 225, 0]);
    const palette = paletteFromRgb([255, 255, 0, 128, 128, 128]);
    expect(rgbOf(palette, downsamplePaletteVote(grid, palette, { colourSpace: "rgb" }).indices[0])).toEqual([128, 128, 128]);
    expect(rgbOf(palette, downsamplePaletteVote(grid, palette, { colourSpace: "oklab" }).indices[0])).toEqual([255, 255, 0]);
  });

  it("alternates a cell split between two colours when ordered dithering is on", () => {
    // Every cell is half red, half blue.
    const grid = gridOf(8, 8, 4, (x) => (x % 4 < 2 ? RED : BLUE));
    const palette = paletteFromRgb([...RED, ...BLUE]);
    const plain = downsamplePaletteVote(grid, palette, noDither);
    const dithered = downsamplePaletteVote(grid, palette, { dither: { mode: "bayer-4", strength: 1 } });
    expect(new Set(plain.indices).size).toBe(1);
    expect(new Set(dithered.indices).size).toBe(2);
  });

  it("returns a transparent image for an empty palette", () => {
    const out = downsamplePaletteVote(gridOf(2, 2, 2, () => RED), paletteFromRgb([]));
    expect(Array.from(out.indices)).toEqual([-1, -1, -1, -1]);
  });
});
