// Reads when a JPEG was taken (EXIF DateTimeOriginal), from the first part of the file only.
// Returns "YYYY-MM-DD HH:MM:SS" (camera's local time), or undefined if the file doesn't say.

export async function readTakenAt(file: Blob): Promise<string | undefined> {
  if (file.type !== 'image/jpeg') return undefined;
  const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return undefined;
  let off = 2;
  while (off + 4 <= v.byteLength) {
    const marker = v.getUint16(off);
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) {
      return fromTiff(v, off + 10, Math.min(v.byteLength, off + 2 + len));
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return undefined; // no EXIF before the image data
    off += 2 + len;
  }
  return undefined;
}

function fromTiff(v: DataView, start: number, end: number): string | undefined {
  if (start + 8 > end) return undefined;
  const little = v.getUint16(start) === 0x4949;
  const u16 = (o: number) => v.getUint16(o, little);
  const u32 = (o: number) => v.getUint32(o, little);
  const findTag = (ifd: number, tag: number): number | undefined => {
    if (ifd + 2 > end) return undefined;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > end) return undefined;
      if (u16(e) === tag) return e;
    }
    return undefined;
  };
  const ifd0 = start + u32(start + 4);
  const exifPointer = findTag(ifd0, 0x8769);
  const entry =
    (exifPointer !== undefined ? findTag(start + u32(exifPointer + 8), 0x9003) : undefined) ?? // DateTimeOriginal
    findTag(ifd0, 0x0132); // DateTime
  if (entry === undefined) return undefined;
  const at = start + u32(entry + 8);
  if (at + 19 > end) return undefined;
  let s = '';
  for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(at + i));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : undefined;
}
