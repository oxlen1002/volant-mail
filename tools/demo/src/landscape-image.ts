import { crc32, deflateSync } from 'node:zlib';

type Rgb = readonly [red: number, green: number, blue: number];

export interface LandscapePalette {
  skyTop: Rgb;
  skyBottom: Rgb;
  sun: Rgb;
  farRidge: Rgb;
  nearRidge: Rgb;
}

/** 取自青绿山水的几组配色 */
export const LANDSCAPE_PALETTES = {
  dawn: { skyTop: [214, 226, 224], skyBottom: [250, 234, 210], sun: [226, 88, 58], farRidge: [176, 205, 200], nearRidge: [18, 72, 74] },
  dusk: { skyTop: [88, 92, 136], skyBottom: [246, 180, 134], sun: [255, 226, 176], farRidge: [170, 126, 142], nearRidge: [38, 36, 62] },
  autumn: { skyTop: [206, 216, 214], skyBottom: [247, 236, 214], sun: [240, 170, 78], farRidge: [214, 186, 144], nearRidge: [122, 56, 30] },
  night: { skyTop: [14, 24, 44], skyBottom: [58, 88, 112], sun: [244, 240, 218], farRidge: [66, 98, 116], nearRidge: [8, 20, 30] },
} satisfies Record<string, LandscapePalette>;

interface LandscapeOptions {
  width: number;
  height: number;
  /** 相同的种子永远画出相同的山 */
  seed: number;
  palette: LandscapePalette;
}

const RIDGE_COUNT = 6;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((state ^ (state >>> 13)) >>> 0) / 0xffffffff;
  };
}

function mix(from: Rgb, to: Rgb, ratio: number): Rgb {
  const blend = (start: number, end: number): number => start + (end - start) * ratio;
  return [blend(from[0], to[0]), blend(from[1], to[1]), blend(from[2], to[2])];
}

/** 一道山脊：几层频率不同的波叠加，尖峰比圆丘更像山 */
function createRidge(random: () => number, baseline: number, amplitude: number): (x: number) => number {
  const waves = [1.3, 2.7, 5.9, 13].map((frequency, index) => ({
    frequency: frequency * (0.8 + random() * 0.5),
    phase: random() * Math.PI * 2,
    weight: 1 / (index * 1.7 + 1),
  }));
  return (x) => baseline - amplitude * waves.reduce((sum, { frequency, phase, weight }) => sum + Math.abs(Math.sin(x * frequency * Math.PI + phase)) * weight, 0);
}

function encodeChunk(type: string, content: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), content]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(content.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return chunk;
}

function encodePng(width: number, height: number, scanlines: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // 8 位 RGB
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    PNG_SIGNATURE,
    encodeChunk('IHDR', header),
    encodeChunk('IDAT', deflateSync(scanlines, { level: 6 })),
    encodeChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 用代码画出的山水图，样例邮件因此不需要附带任何外部图片素材 */
export function drawLandscape({ width, height, seed, palette }: LandscapeOptions): Buffer {
  const random = createRandom(seed);
  const sun = { x: 0.2 + random() * 0.6, y: 0.2 + random() * 0.12, radius: 0.055 + random() * 0.02 };
  const ridges = Array.from({ length: RIDGE_COUNT }, (_, index) => {
    const depth = index / (RIDGE_COUNT - 1);
    return { color: mix(palette.farRidge, palette.nearRidge, depth ** 1.25), heightAt: createRidge(random, 0.56 + depth * 0.43, 0.13 + random() * 0.05) };
  });
  const aspect = width / height;
  const scanlines = Buffer.alloc((width * 3 + 1) * height);
  for (let column = 0; column < width; column += 1) {
    const x = column / width;
    const crests = ridges.map(({ heightAt }) => heightAt(x));
    for (let row = 0; row < height; row += 1) {
      const y = row / height;
      const ridgeIndex = crests.findLastIndex((crest) => y > crest);
      const ridge = ridges[ridgeIndex];
      let color: Rgb;
      if (ridge) {
        // 山脚渐渐隐入雾气，层与层之间才有距离
        const mist = Math.min(1, (y - (crests[ridgeIndex] ?? 0)) * 3.4);
        color = mix(ridge.color, palette.skyBottom, mist * 0.5);
      } else {
        const distance = Math.hypot((x - sun.x) * aspect, y - sun.y);
        const glow = Math.max(0, 1 - distance / (sun.radius * 5)) ** 2 * 0.35;
        const sky = mix(palette.skyTop, palette.skyBottom, Math.min(1, y * 1.7));
        color = distance < sun.radius ? palette.sun : mix(sky, palette.sun, glow);
      }
      const offset = row * (width * 3 + 1) + 1 + column * 3;
      scanlines[offset] = color[0];
      scanlines[offset + 1] = color[1];
      scanlines[offset + 2] = color[2];
    }
  }
  return encodePng(width, height, scanlines);
}
