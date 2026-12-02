// Reading and writing 8-bit PNG files for the benchmark scripts (the browser page decodes with the browser).

import { readFileSync, writeFileSync } from "node:fs";
import { decode, encode } from "fast-png";
import type { Raster } from "@techbypixel/pixelkit";

export function readPng(path: string): Raster {
  const png = decode(readFileSync(path));
  if (png.depth !== 8) throw new Error(`${path}: only 8-bit PNG is supported`);
  const pixels = png.width * png.height;
  const data = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < pixels; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = png.data[i * png.channels + (png.channels >= 3 ? c : 0)];
    data[i * 4 + 3] = png.channels === 4 || png.channels === 2 ? png.data[i * png.channels + png.channels - 1] : 255;
  }
  return { width: png.width, height: png.height, data };
}

export function writePng(path: string, image: Raster): void {
  writeFileSync(path, encode({ width: image.width, height: image.height, data: new Uint8Array(image.data.buffer), channels: 4, depth: 8 }));
}
