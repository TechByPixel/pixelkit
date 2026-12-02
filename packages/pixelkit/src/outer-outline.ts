// The classic 1-pixel outline: every transparent pixel that touches the subject on one of its four sides
// takes one fixed colour. The outline colour is added to the palette when it is not already in it.

import { srgbToOklab } from "./oklab-colour.ts";
import { parseHex } from "./hex-colours.ts";
import type { IndexedImage, Palette } from "./raster.ts";

/** Index of an sRGB colour in the palette, adding it at the end when it is not there yet. */
function indexOfColour(palette: Palette, rgb: [number, number, number]): { palette: Palette; index: number } {
  for (let j = 0; j < palette.size; j++)
    if (palette.rgb[j * 3] === rgb[0] && palette.rgb[j * 3 + 1] === rgb[1] && palette.rgb[j * 3 + 2] === rgb[2]) return { palette, index: j };
  const grown: Palette = { size: palette.size + 1, rgb: new Uint8Array(palette.rgb.length + 3), lab: new Float32Array(palette.lab.length + 3) };
  grown.rgb.set(palette.rgb);
  grown.rgb.set(rgb, palette.rgb.length);
  grown.lab.set(palette.lab);
  srgbToOklab(rgb[0], rgb[1], rgb[2], grown.lab, palette.lab.length);
  return { palette: grown, index: palette.size };
}

/** A copy of the image with a 1-pixel outline of `colour` ("#rrggbb") around the subject; the input is not changed. */
export function addOuterOutline(image: IndexedImage, colour: string): IndexedImage {
  const { width, height } = image;
  const { palette, index } = indexOfColour(image.palette, parseHex(colour));
  const source = image.indices;
  const indices = source.slice();
  const visible = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && source[y * width + x] >= 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (source[i] < 0 && (visible(x - 1, y) || visible(x + 1, y) || visible(x, y - 1) || visible(x, y + 1))) indices[i] = index;
    }
  return { width, height, indices, palette };
}
