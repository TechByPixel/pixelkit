// Where source images come from (the fixed input set or a user file) and how they become RGBA bytes.

export interface InputEntry {
  id: string;
  file: string;
  label: string;
  kind: string;
  width: number;
  height: number;
  targetHeight: number;
  colours: number;
}

export type ImageSource = { kind: "input"; entry: InputEntry } | { kind: "file"; file: File };

export interface DecodedImage {
  width: number;
  height: number;
  /** RGBA bytes, straight alpha. */
  data: ArrayBuffer;
}

function isInputEntry(value: unknown): value is InputEntry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.file === "string" &&
    typeof v.label === "string" &&
    typeof v.kind === "string" &&
    typeof v.width === "number" &&
    typeof v.height === "number" &&
    typeof v.targetHeight === "number" &&
    typeof v.colours === "number"
  );
}

/** Loads and validates /inputs/inputs.json. Throws with a readable message on any problem. */
export async function fetchInputList(): Promise<InputEntry[]> {
  const response = await fetch("/inputs/inputs.json");
  if (!response.ok) throw new Error(`Could not load inputs.json (HTTP ${response.status})`);
  const json: unknown = await response.json();
  if (!Array.isArray(json) || !json.every(isInputEntry)) throw new Error("inputs.json is not in the expected format");
  return json;
}

/** Stable id for a user file, so the same file is only sent to the worker once. */
export function fileImageId(file: File): string {
  return `file:${file.name}:${file.size}:${file.lastModified}`;
}

async function sourceBlob(source: ImageSource): Promise<Blob> {
  if (source.kind === "file") return source.file;
  const response = await fetch(`/inputs/${encodeURIComponent(source.entry.file)}`);
  if (!response.ok) throw new Error(`Could not load ${source.entry.file} (HTTP ${response.status})`);
  return response.blob();
}

/** Decodes without premultiplying or colour conversion, then reads the RGBA bytes through a 2D canvas. */
export async function decodeImageSource(source: ImageSource): Promise<DecodedImage> {
  const blob = await sourceBlob(source);
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("The browser could not create a 2D canvas");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: pixels.width, height: pixels.height, data: pixels.data.buffer };
  } finally {
    bitmap.close();
  }
}

/** Accepts an image file dropped anywhere on the page. */
export function installPageFileDrop(onFile: (file: File) => void): void {
  document.addEventListener("dragover", (event) => {
    if (event.dataTransfer?.types.includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  });
  document.addEventListener("drop", (event) => {
    const file = event.dataTransfer?.files[0];
    if (!file) return;
    event.preventDefault();
    if (file.type.startsWith("image/")) onFile(file);
  });
}
