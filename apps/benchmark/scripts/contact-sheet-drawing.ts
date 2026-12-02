// Drawing helpers for the benchmark's contact sheets: whole-number enlargement, a smooth reduction for the
// source reference, pasting with transparency, and a tiny digit font so each panel carries its number.

import { linearToSrgbByte } from "@techbypixel/pixelkit";
import { SRGB_TO_LINEAR } from "../src/lib/srgb-linear-table.ts";
import { createRaster, type Raster } from "@techbypixel/pixelkit";

/** Enlarge by a whole factor, every pixel becoming a square block. */
export function enlarge(image: Raster, factor: number): Raster {
  const out = createRaster(image.width * factor, image.height * factor);
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const p = (Math.floor(y / factor) * image.width + Math.floor(x / factor)) * 4;
      out.data.set(image.data.subarray(p, p + 4), (y * out.width + x) * 4);
    }
  return out;
}

/** Area-average an image down (or sample it up) to the given size, in linear light with premultiplied alpha. */
export function shrinkSmooth(image: Raster, width: number, height: number): Raster {
  const out = createRaster(width, height);
  const sx = image.width / width;
  const sy = image.height / height;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let v = y0; v < y1 && v < image.height; v++)
        for (let u = x0; u < x1 && u < image.width; u++) {
          const p = (v * image.width + u) * 4;
          const alpha = image.data[p + 3] / 255;
          r += SRGB_TO_LINEAR[image.data[p]] * alpha;
          g += SRGB_TO_LINEAR[image.data[p + 1]] * alpha;
          b += SRGB_TO_LINEAR[image.data[p + 2]] * alpha;
          a += alpha;
          n++;
        }
      if (a === 0 || n === 0) continue;
      const o = (y * width + x) * 4;
      out.data[o] = linearToSrgbByte(r / a);
      out.data[o + 1] = linearToSrgbByte(g / a);
      out.data[o + 2] = linearToSrgbByte(b / a);
      out.data[o + 3] = Math.round((a / n) * 255);
    }
  return out;
}

/** Paste `image` onto `target` at (left, top), blending by alpha. */
export function blit(target: Raster, image: Raster, left: number, top: number): void {
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const p = (y * image.width + x) * 4;
      const a = image.data[p + 3] / 255;
      if (a === 0) continue;
      const o = ((top + y) * target.width + left + x) * 4;
      for (let c = 0; c < 3; c++) target.data[o + c] = Math.round(image.data[p + c] * a + target.data[o + c] * (1 - a));
      target.data[o + 3] = 255;
    }
}

// 3×5 digits, one string of 15 cells per digit, row by row.
const DIGITS = [
  "111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
  "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111",
];

/** Draw a non-negative whole number in light grey, each font cell `scale` pixels wide. */
export function drawNumber(target: Raster, left: number, top: number, value: number, scale: number): void {
  String(value)
    .split("")
    .forEach((digit, position) => {
      const cells = DIGITS[Number(digit)];
      for (let cy = 0; cy < 5; cy++)
        for (let cx = 0; cx < 3; cx++) {
          if (cells[cy * 3 + cx] !== "1") continue;
          for (let dy = 0; dy < scale; dy++)
            for (let dx = 0; dx < scale; dx++) {
              const o = ((top + cy * scale + dy) * target.width + left + position * 4 * scale + cx * scale + dx) * 4;
              target.data.set([235, 235, 235, 255], o);
            }
        }
    });
}

const SHEET_BACKGROUND = [58, 62, 74, 255];
const GAP = 8;
const LABEL_HEIGHT = 12;

/** Panels of equal size side by side on a neutral ground, each with its position number (0, 1, 2, …) above it. */
export function composeSheet(panels: Raster[]): Raster {
  const panelW = panels[0].width;
  const panelH = panels[0].height;
  const sheet = createRaster(GAP + panels.length * (panelW + GAP), GAP * 2 + LABEL_HEIGHT + panelH);
  for (let p = 0; p < sheet.data.length; p += 4) sheet.data.set(SHEET_BACKGROUND, p);
  panels.forEach((panel, index) => {
    const x = GAP + index * (panelW + GAP);
    drawNumber(sheet, x, GAP, index, 2);
    blit(sheet, panel, x, GAP + LABEL_HEIGHT);
  });
  return sheet;
}
