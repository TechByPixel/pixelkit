// "#rrggbb" colour strings at the edges of the API: palettes and outline colours given by the caller, and
// the palette returned with a result.

import type { Palette } from "./raster.ts";

const HEX_COLOUR = /^#?([0-9a-f]{6})$/i;

/** "#rrggbb" or "rrggbb" (any case) → [r, g, b]. Throws a TypeError for anything else. */
export function parseHex(hex: string): [number, number, number] {
  const match = typeof hex === "string" ? HEX_COLOUR.exec(hex.trim()) : null;
  if (!match) throw new TypeError(`Expected a colour written as "#rrggbb", got ${JSON.stringify(hex)}.`);
  const value = parseInt(match[1], 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

/** The colours of a palette as lower-case "#rrggbb" strings, in palette order. */
export function paletteToHex(palette: Palette): string[] {
  const out: string[] = [];
  for (let j = 0; j < palette.size; j++) {
    const value = (palette.rgb[j * 3] << 16) | (palette.rgb[j * 3 + 1] << 8) | palette.rgb[j * 3 + 2];
    out.push("#" + value.toString(16).padStart(6, "0"));
  }
  return out;
}
