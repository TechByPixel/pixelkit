// Images as plain data, so every algorithm here runs without the DOM: in a browser page, a Web Worker or
// Node. `Raster` has the same shape as the browser's ImageData.

/**
 * RGBA, 8 bits per channel, sRGB, straight (not premultiplied) alpha, row by row. Rasters PixelKit creates
 * are backed by a plain ArrayBuffer (`Raster<ArrayBuffer>`), so their data can go straight into `new ImageData()`.
 */
export interface Raster<Buffer extends ArrayBufferLike = ArrayBufferLike> {
  width: number;
  height: number;
  data: Uint8ClampedArray<Buffer>;
}

/** Any RGBA image the functions only read: straight alpha, 4 bytes per pixel row by row. ImageData fits. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray | Uint8Array;
}

/** A pixel counts as visible from this alpha upward. Sprites end up with alpha 0 or 255 only. */
export const VISIBLE_ALPHA = 128;

/** Index of a transparent pixel in an `IndexedImage`. */
export const TRANSPARENT = -1;

/** A palette in both forms the algorithms need: sRGB bytes for output, OKLab for colour distances. */
export interface Palette {
  size: number;
  /** r, g, b per colour, 0–255. */
  rgb: Uint8Array;
  /** L, a, b per colour (OKLab). */
  lab: Float32Array;
}

/** One palette index per pixel, `TRANSPARENT` where nothing is drawn. This is what cleanup and outline work on. */
export interface IndexedImage {
  width: number;
  height: number;
  indices: Int16Array;
  palette: Palette;
}

/** A fully transparent raster. */
export function createRaster(width: number, height: number): Raster<ArrayBuffer> {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** Paint an indexed image as RGBA; transparent pixels become fully transparent black. */
export function renderIndexed(image: IndexedImage): Raster<ArrayBuffer> {
  const out = createRaster(image.width, image.height);
  const { indices, palette } = image;
  for (let i = 0, p = 0; i < indices.length; i++, p += 4) {
    const c = indices[i];
    if (c < 0) continue;
    out.data[p] = palette.rgb[c * 3];
    out.data[p + 1] = palette.rgb[c * 3 + 1];
    out.data[p + 2] = palette.rgb[c * 3 + 2];
    out.data[p + 3] = 255;
  }
  return out;
}
