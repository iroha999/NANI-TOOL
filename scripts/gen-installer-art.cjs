// NANI TOOL — インストーラ用アート生成 (依存なし)
// 紫×青の流線形グラフィックを数式で描画し、NSIS 用 BMP(24bit) と
// 確認用 PNG を出力する。
//
//   node scripts/gen-installer-art.cjs
//
// 出力:
//   build/installerSidebar.bmp   164x314  (Welcome/Finish ページ左の縦帯)
//   build/uninstallerSidebar.bmp 164x314  (同じ絵)
//   build/installerHeader.bmp    150x57   (内部ページ上部のヘッダ)
//   build/preview-*.png                    (目視確認用)

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'build');
fs.mkdirSync(OUT, { recursive: true });

// --- 小物 ---
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

// パレット(落ち着いたマット調。発光させない)
const NAVY_TOP = [14, 18, 38];    // #0e1226 深い紺
const NAVY_BOT = [30, 24, 52];    // #1e1834 紺→くすんだ紫
const STEEL = [92, 122, 182];     // #5c7ab6 くすんだ青
const SLATE = [104, 98, 164];     // #6862a4 くすんだ藍
const MAUVE = [142, 112, 174];    // #8e70ae くすんだ紫

// 流線(リボン): 中心曲線まわりにガウス減衰。加算ではなく通常合成(重ね)で
// 薄くのせるだけにして、光らない落ち着いた帯にする。gain=最大不透明度。
function makeRibbons(W, H, vertical) {
  const L = vertical ? H : W; // 流れる方向の長さ
  return [
    { amp: W * 0.22, freq: 1.4, phase: 0.0, base: W * 0.32, sigma: W * 0.17, col: STEEL, gain: 0.52 },
    { amp: W * 0.26, freq: 1.1, phase: 1.9, base: W * 0.56, sigma: W * 0.20, col: MAUVE, gain: 0.56 },
    { amp: W * 0.17, freq: 1.8, phase: 3.1, base: W * 0.64, sigma: W * 0.14, col: SLATE, gain: 0.42 },
  ].map((r) => ({ ...r, _L: L }));
}

function curveX(r, u, W) {
  // u: 0..1 (流れ方向の位置)。2 つの正弦を重ねて自然なうねりに。
  const t = u * Math.PI * 2;
  return r.base
    + r.amp * Math.sin(t * r.freq + r.phase)
    + r.amp * 0.4 * Math.sin(t * (r.freq * 0.5) + r.phase * 1.7);
}

function render(W, H, vertical) {
  const ribbons = makeRibbons(W, H, vertical);
  const buf = new Float32Array(W * H * 3);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // 背景: 縦グラデ + 斜めの明度変化
      const ty = y / (H - 1);
      const tx = x / (W - 1);
      let bg = mix(NAVY_TOP, NAVY_BOT, smooth(ty));
      const diag = smooth(clamp(0.5 + (tx - 0.5) * 0.8 + (ty - 0.5) * 0.4, 0, 1));
      bg = mix(bg, [bg[0] + 10, bg[1] + 6, bg[2] + 22], diag * 0.5);

      let R = bg[0], G = bg[1], B = bg[2];

      // 流線(通常合成で薄く重ねる。光らせない)
      const u = vertical ? y / (H - 1) : x / (W - 1);
      const across = vertical ? x : y;
      const scale = vertical ? 1 : H / W; // ヘッダは縦が狭いので sigma を縮める
      for (const r of ribbons) {
        const cx = vertical ? curveX(r, u, W) : curveX(r, u, W) * (H / W);
        const sigma = r.sigma * scale;
        const dx = across - cx;
        const a = r.gain * Math.exp(-(dx * dx) / (2 * sigma * sigma)); // 0..gain の不透明度
        R = lerp(R, r.col[0], a);
        G = lerp(G, r.col[1], a);
        B = lerp(B, r.col[2], a);
      }

      // 左端を少し落として帯の立体感(サイドバーのみ)
      if (vertical) {
        const edge = smooth(clamp(tx / 0.12, 0, 1));
        R *= lerp(0.55, 1, edge); G *= lerp(0.55, 1, edge); B *= lerp(0.6, 1, edge);
      }

      // 下部に向けてわずかに締める(ビネット)
      const vig = 1 - 0.18 * smooth(clamp((ty - 0.7) / 0.3, 0, 1));
      R *= vig; G *= vig; B *= vig;

      const i = (y * W + x) * 3;
      buf[i] = clamp(R, 0, 255);
      buf[i + 1] = clamp(G, 0, 255);
      buf[i + 2] = clamp(B, 0, 255);
    }
  }
  return buf; // RGB float
}

// --- BMP(24bit, BGR, 下から上) ---
function writeBMP(file, buf, W, H) {
  const rowRaw = W * 3;
  const pad = (4 - (rowRaw % 4)) % 4;
  const rowSize = rowRaw + pad;
  const pixelSize = rowSize * H;
  const fileSize = 54 + pixelSize;
  const out = Buffer.alloc(fileSize);
  out.write('BM', 0);
  out.writeUInt32LE(fileSize, 2);
  out.writeUInt32LE(54, 10);         // pixel data offset
  out.writeUInt32LE(40, 14);         // DIB header size
  out.writeInt32LE(W, 18);
  out.writeInt32LE(H, 22);
  out.writeUInt16LE(1, 26);          // planes
  out.writeUInt16LE(24, 28);         // bpp
  out.writeUInt32LE(pixelSize, 34);
  out.writeInt32LE(2835, 38);        // x ppm
  out.writeInt32LE(2835, 42);        // y ppm
  let p = 54;
  for (let y = H - 1; y >= 0; y--) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      out[p++] = Math.round(buf[i + 2]); // B
      out[p++] = Math.round(buf[i + 1]); // G
      out[p++] = Math.round(buf[i]);     // R
    }
    for (let k = 0; k < pad; k++) out[p++] = 0;
  }
  fs.writeFileSync(file, out);
}

// --- PNG(確認用, フィルタ0 + zlib) ---
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function writePNG(file, buf, W, H) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  let p = 0;
  for (let y = 0; y < H; y++) {
    raw[p++] = 0; // filter: none
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      raw[p++] = Math.round(buf[i]);
      raw[p++] = Math.round(buf[i + 1]);
      raw[p++] = Math.round(buf[i + 2]);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8bit, truecolor
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(file, Buffer.concat([
    sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
}

function gen(name, W, H, vertical) {
  const buf = render(W, H, vertical);
  writeBMP(path.join(OUT, `${name}.bmp`), buf, W, H);
  writePNG(path.join(OUT, `preview-${name}.png`), buf, W, H);
  console.log(`  ${name}: ${W}x${H}`);
}

console.log('Generating installer art...');
gen('installerSidebar', 164, 314, true);
fs.copyFileSync(path.join(OUT, 'installerSidebar.bmp'), path.join(OUT, 'uninstallerSidebar.bmp'));
gen('installerHeader', 150, 57, false);
console.log('Done ->', OUT);
