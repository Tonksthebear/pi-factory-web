import { deflateSync } from "node:zlib";

export interface PwaIconSpec {
  readonly fileName: string;
  readonly path: string;
  readonly size: number;
}

export const PWA_ICON_SPECS: readonly PwaIconSpec[] = [
  { fileName: "icons/apple-touch-icon.png", path: "/icons/apple-touch-icon.png", size: 180 },
  { fileName: "icons/icon-192.png", path: "/icons/icon-192.png", size: 192 },
  { fileName: "icons/icon-512.png", path: "/icons/icon-512.png", size: 512 },
] as const;

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const body = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crcBuf]);
}

function encodePng(width: number, height: number, rgba: Buffer): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function distRoundedRect(
  px: number,
  py: number,
  cx: number,
  cy: number,
  hw: number,
  hh: number,
  r: number,
): number {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function blend(
  dst: Buffer,
  idx: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  const a = Math.max(0, Math.min(1, alpha));
  dst[idx] = Math.round(dst[idx]! * (1 - a) + r * a);
  dst[idx + 1] = Math.round(dst[idx + 1]! * (1 - a) + g * a);
  dst[idx + 2] = Math.round(dst[idx + 2]! * (1 - a) + b * a);
  dst[idx + 3] = 255;
}

export function renderPwaIconPng(size: number): Buffer {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      rgba[idx] = 20;
      rgba[idx + 1] = 22;
      rgba[idx + 2] = 27;
      rgba[idx + 3] = 255;

      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;

      const dPanel = distRoundedRect(u, v, 0.5, 0.5, 0.4, 0.4, 0.14) * size;
      if (dPanel < 1.5) {
        blend(rgba, idx, 30, 33, 44, 0.5 - dPanel);
      }
      const borderDist = Math.abs(dPanel);
      if (borderDist < 1.5) {
        blend(rgba, idx, 62, 70, 96, (1.2 - borderDist) * 0.7);
      }

      const dStem = distRoundedRect(u, v, 0.365, 0.5, 0.055, 0.22, 0.025) * size;
      const dTop = distRoundedRect(u, v, 0.505, 0.335, 0.195, 0.055, 0.025) * size;
      const dMid = distRoundedRect(u, v, 0.47, 0.505, 0.16, 0.05, 0.025) * size;
      const dGlyph = Math.min(dStem, dTop, dMid);
      if (dGlyph < 1.0) {
        blend(rgba, idx, 248, 250, 252, 0.5 - dGlyph);
      }

      const dDot = (Math.hypot(u - 0.655, v - 0.655) - 0.068) * size;
      if (dDot < 1.0) {
        blend(rgba, idx, 99, 102, 241, 0.5 - dDot);
      }
    }
  }
  return encodePng(size, size, rgba);
}
