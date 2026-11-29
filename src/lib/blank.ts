// Spots completely black, white or empty frames on the device, so they are always caught.
// Looks at a tiny version of the preview: a blank frame has almost no variation in brightness.

const SIDE = 64;

export async function isBlankFrame(image: Blob): Promise<boolean> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, SIDE, SIDE);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, SIDE, SIDE);

  let sum = 0;
  let sumSq = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    sum += y;
    sumSq += y * y;
  }
  const mean = sum / n;
  const spread = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  // Nearly black or nearly white with almost no detail, or a single flat colour.
  return (spread < 4 && (mean < 20 || mean > 240)) || spread < 1.5;
}
