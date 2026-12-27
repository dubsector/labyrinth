// Draws the icons of the phone app from the mark in src/shell.js and writes them into
// src/app-icons.js: "node tools/icons.mjs". Only needed when the mark changes.
//
//   icon      the mark on its dark tile, with round corners
//   maskable  the same without corners and smaller, for a phone that cuts icons to
//             a shape of its own: the whole mark is inside the circle that is always kept
import { deflateSync } from "node:zlib";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { MINOTAUR } from "../src/shell.js";

const [TILE, MARK] = [[0x00, 0x10, 0x00], [0x33, 0xf5, 0x33]];
// How see-through a point of the tile is, in 16ths, by asking 16 spots in it.
const SHADES = 16;
const CORNER = 96 / 512;

function corner(x, y, size) {
  const r = CORNER * size;
  let inside = 0;
  for (let i = 0; i < SHADES; i++) {
    const [px, py] = [x + ((i % 4) + 0.5) / 4, y + (Math.floor(i / 4) + 0.5) / 4];
    const dx = Math.max(r - px, px - (size - r), 0);
    const dy = Math.max(r - py, py - (size - r), 0);
    if (dx * dx + dy * dy <= r * r) inside++;
  }
  return inside;
}

// One row after another, a byte for each point: 0 to 16 the tile, 17 the mark.
export function points(size, maskable) {
  const cell = Math.floor((size * (maskable ? 0.5625 : 0.75)) / 16);
  const from = (size - cell * 16) / 2;
  const all = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const row = MINOTAUR[Math.floor((y - from) / cell)] || [];
    for (let x = 0; x < size; x++) {
      const column = Math.floor((x - from) / cell);
      all[y * size + x] = row.some(([a, b]) => column >= a && column <= b) ? SHADES + 1 : maskable ? SHADES : corner(x, y, size);
    }
  }
  return all;
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (bytes) => (bytes.reduce((sum, byte) => TABLE[(sum ^ byte) & 255] ^ (sum >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
function chunk(name, data) {
  const body = Buffer.concat([Buffer.from(name, "latin1"), Buffer.from(data)]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([length, body, sum]);
}

export function png(size, maskable) {
  const all = points(size, maskable);
  const rows = Buffer.alloc(size * (size + 1));
  for (let y = 0; y < size; y++) rows.set(all.subarray(y * size, (y + 1) * size), y * (size + 1) + 1);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 3, 0, 0, 0], 8);
  const colors = [...Array(SHADES + 1).fill(TILE), MARK].flat();
  const clear = Array.from({ length: SHADES + 1 }, (_, i) => Math.round((i * 255) / SHADES));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("PLTE", colors), chunk("tRNS", clear), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", [])]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const made = { icon192: png(192, false), icon512: png(512, false), maskable: png(512, true) };
  await writeFile(
    new URL("../src/app-icons.js", import.meta.url),
    `// The icons of the phone app, as PNG files. Made by tools/icons.mjs from the mark in shell.js.\nexport const ICONS = {\n${Object.entries(made).map(([name, file]) => `  ${name}: "${file.toString("base64")}",\n`).join("")}};\n`
  );
  for (const [name, file] of Object.entries(made)) console.log(name, file.length, "bytes");
}
