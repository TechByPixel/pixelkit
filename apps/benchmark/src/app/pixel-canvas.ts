// Drawing RGBA bytes onto canvases and sizing them on screen.

/** Puts the bytes on `canvas` at their native size (the canvas is resized to match). */
export function drawRgba(canvas: HTMLCanvasElement, width: number, height: number, data: ArrayBuffer): void {
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser could not create a 2D canvas");
  context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
}

/** Copies one canvas's pixels onto another of the same size. */
export function copyCanvas(from: HTMLCanvasElement, to: HTMLCanvasElement): void {
  to.width = from.width;
  to.height = from.height;
  const context = to.getContext("2d");
  if (!context) throw new Error("The browser could not create a 2D canvas");
  context.drawImage(from, 0, 0);
}

/** Sets the on-screen (CSS) size in pixels. */
export function setDisplaySize(canvas: HTMLCanvasElement, width: number, height: number): void {
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
}
