// Ready-made palettes the benchmark can map onto instead of building a palette from the image.
// Hex values and credits are copied from pixel-tools (src/lib/colour/preset-palettes.ts), which checked them
// against the Lospec palette list on 2026-11-27. None of those pages states a licence; we credit the author.

import { paletteFromRgb, parseHex, type Palette } from "@techbypixel/pixelkit";

export interface PresetPalette {
  id: string;
  name: string;
  /** "#rrggbb" codes in the order the source publishes them. */
  colours: string[];
  credit: { by: string; url: string };
}

export const PRESET_PALETTES: PresetPalette[] = [
  {
    id: "pico-8",
    name: "PICO-8 (16)",
    credit: { by: "Lexaloffle Games", url: "https://www.lexaloffle.com/pico-8.php" },
    colours: ["#000000", "#1d2b53", "#7e2553", "#008751", "#ab5236", "#5f574f", "#c2c3c7", "#fff1e8", "#ff004d", "#ffa300", "#ffec27", "#00e436", "#29adff", "#83769c", "#ff77a8", "#ffccaa"],
  },
  {
    id: "sweetie-16",
    name: "Sweetie 16",
    credit: { by: "GrafxKid", url: "https://lospec.com/palette-list/sweetie-16" },
    colours: ["#1a1c2c", "#5d275d", "#b13e53", "#ef7d57", "#ffcd75", "#a7f070", "#38b764", "#257179", "#29366f", "#3b5dc9", "#41a6f6", "#73eff7", "#f4f4f4", "#94b0c2", "#566c86", "#333c57"],
  },
  {
    id: "endesga-32",
    name: "ENDESGA 32",
    credit: { by: "ENDESGA", url: "https://lospec.com/palette-list/endesga-32" },
    colours: [
      "#be4a2f", "#d77643", "#ead4aa", "#e4a672", "#b86f50", "#733e39", "#3e2731", "#a22633",
      "#e43b44", "#f77622", "#feae34", "#fee761", "#63c74d", "#3e8948", "#265c42", "#193c3e",
      "#124e89", "#0099db", "#2ce8f5", "#ffffff", "#c0cbdc", "#8b9bb4", "#5a6988", "#3a4466",
      "#262b44", "#181425", "#ff0044", "#68386c", "#b55088", "#f6757a", "#e8b796", "#c28569",
    ],
  },
];

/** The preset with this id as a `Palette`, or null when there is none. */
export function presetPalette(id: string): Palette | null {
  const found = PRESET_PALETTES.find((p) => p.id === id);
  if (!found) return null;
  const rgb = new Uint8Array(found.colours.length * 3);
  found.colours.forEach((hex, i) => rgb.set(parseHex(hex), i * 3));
  return paletteFromRgb(rgb);
}
