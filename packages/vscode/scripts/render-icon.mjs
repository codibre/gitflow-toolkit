// Renders the marketplace icon (media/icon.png, 256x256) from the activity
// bar icon (media/gitflow.svg): its strokes in white on a rounded square.
// Supports the SVG subset that file uses: <circle> and <path> with M, L, H,
// V, C and Z commands (absolute or relative), round caps and joins.
//   node scripts/render-icon.mjs          write media/icon.png
//   node scripts/render-icon.mjs --check  fail if media/icon.png is stale
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIZE = 256;
const RADIUS = 48; // corner radius of the background
const INSET = 40; // padding around the 24x24 drawing
const BACKGROUND = [0x0f, 0x76, 0x6e]; // teal
const FOREGROUND = [0xff, 0xff, 0xff];
const SAMPLES = 4; // per axis: 16 samples per pixel for antialiasing

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(packageRoot, 'media/gitflow.svg');
const target = path.join(packageRoot, 'media/icon.png');

function attributes(tag) {
  const result = {};
  for (const [, name, value] of tag.matchAll(/([\w-]+)="([^"]*)"/g)) {
    result[name] = value;
  }
  return result;
}

/** Flattens a path's `d` into polylines (arrays of [x, y]). */
function polylines(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
  const lines = [];
  let line = [];
  let command = '';
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let index = 0;
  const number = () => Number(tokens[index++]);
  while (index < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[index])) {
      command = tokens[index++];
    }
    const relative = command === command.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    switch (command.toUpperCase()) {
      case 'M':
        if (line.length > 1) lines.push(line);
        x = ox + number();
        y = oy + number();
        [startX, startY] = [x, y];
        line = [[x, y]];
        command = relative ? 'l' : 'L'; // further pairs are line-tos
        break;
      case 'L':
        x = ox + number();
        y = oy + number();
        line.push([x, y]);
        break;
      case 'H':
        x = ox + number();
        line.push([x, y]);
        break;
      case 'V':
        y = oy + number();
        line.push([x, y]);
        break;
      case 'C': {
        const [x1, y1, x2, y2, x3, y3] = [ox + number(), oy + number(), ox + number(), oy + number(), ox + number(), oy + number()];
        const [x0, y0] = [x, y];
        for (let step = 1; step <= 32; step++) {
          const t = step / 32;
          const u = 1 - t;
          line.push([
            u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
            u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
          ]);
        }
        [x, y] = [x3, y3];
        break;
      }
      case 'Z':
        line.push([startX, startY]);
        [x, y] = [startX, startY];
        break;
      default:
        throw new Error(`unsupported path command ${command} in ${source}`);
    }
  }
  if (line.length > 1) lines.push(line);
  return lines;
}

function segmentDistance(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function insideRoundedSquare(px, py) {
  const cx = Math.max(RADIUS, Math.min(SIZE - RADIUS, px));
  const cy = Math.max(RADIUS, Math.min(SIZE - RADIUS, py));
  return Math.hypot(px - cx, py - cy) <= RADIUS;
}

function render() {
  const svg = readFileSync(source, 'utf8');
  const root = attributes(svg.match(/<svg[^>]*>/)[0]);
  const [, , width] = root.viewBox.split(/\s+/).map(Number);
  const scale = (SIZE - 2 * INSET) / width;
  const half = (Number(root['stroke-width'] ?? 1) * scale) / 2;
  const at = ([px, py]) => [INSET + px * scale, INSET + py * scale];

  const circles = [...svg.matchAll(/<circle[^>]*>/g)].map(([tag]) => {
    const { cx, cy, r } = attributes(tag);
    return { center: at([Number(cx), Number(cy)]), r: Number(r) * scale };
  });
  const segments = [...svg.matchAll(/<path[^>]*>/g)].flatMap(([tag]) =>
    polylines(attributes(tag).d).flatMap((line) => line.slice(1).map((point, i) => [at(line[i]), at(point)])),
  );
  const onStroke = (px, py) =>
    circles.some(({ center: [cx, cy], r }) => Math.abs(Math.hypot(px - cx, py - cy) - r) <= half) ||
    segments.some(([a, b]) => segmentDistance(px, py, a, b) <= half);

  const pixels = Buffer.alloc(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let background = 0;
      let stroke = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const px = x + (sx + 0.5) / SAMPLES;
          const py = y + (sy + 0.5) / SAMPLES;
          if (insideRoundedSquare(px, py)) {
            background++;
            if (onStroke(px, py)) stroke++;
          }
        }
      }
      const offset = (y * SIZE + x) * 4;
      const mix = background === 0 ? 0 : stroke / background;
      for (let channel = 0; channel < 3; channel++) {
        pixels[offset + channel] = Math.round(BACKGROUND[channel] * (1 - mix) + FOREGROUND[channel] * mix);
      }
      pixels[offset + 3] = Math.round((255 * background) / (SAMPLES * SAMPLES));
    }
  }
  return pixels;
}

/** Scanlines with filter type 0, as encodePng writes them. */
function scanlines(pixels) {
  const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
  for (let y = 0; y < SIZE; y++) {
    pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
  }
  return raw;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA, no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(scanlines(pixels), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The scanlines of a PNG this script wrote (compared without re-encoding: zlib output may vary). */
function decodedScanlines(png) {
  const parts = [];
  for (let offset = 8; offset < png.length; ) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') parts.push(png.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  return inflateSync(Buffer.concat(parts));
}

const pixels = render();
if (process.argv.includes('--check')) {
  let current;
  try {
    current = decodedScanlines(readFileSync(target));
  } catch (error) {
    console.error(`render-icon: cannot read ${target}: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  // Tolerate the odd edge sample that floating point puts on the other side.
  const expected = scanlines(pixels);
  let differing = current.length === expected.length ? 0 : expected.length;
  for (let i = 0; i < Math.min(current.length, expected.length); i++) {
    if (current[i] !== expected[i]) differing++;
  }
  if (differing > expected.length * 0.005) {
    console.error('render-icon: media/icon.png is out of date; run node scripts/render-icon.mjs');
    process.exit(1);
  }
  console.log('render-icon: media/icon.png is up to date');
} else {
  writeFileSync(target, encodePng(pixels));
  console.log(`render-icon: wrote ${path.relative(process.cwd(), target) || target}`);
}
