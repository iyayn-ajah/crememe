import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { spawn } from 'child_process';
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';

const FONT_NAME = 'MemegenFont';
const FONT_MAIN = `"${FONT_NAME}", "Titillium Web", Impact, "Arial Black", sans-serif`;
const FONT_EMOJI = '"Noto Color Emoji", "Segoe UI Emoji", "Apple Color Emoji", "Twemoji Mozilla", sans-serif';
const EMOJI_REGEX = /(\p{Emoji_Presentation}|\p{Extended_Pictographic})(?:\uFE0F|\uFE0E|[\u{1F3FB}-\u{1F3FF}]|\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic})(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)*/gu;

const EMOJI_SCALE = 1.18;
const MAX_SIZE = Math.floor(0.99 * 1024 * 1024);
const MAX_VIDEO_DURATION = 5;
const TMP_BASE = fs.existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir();

const emojiCache = new Map();
let fontPromise = null;
let sharpPromise = null;

const getSharp = () => {
  if (!sharpPromise) {
    sharpPromise = import('sharp').then(m => m.default).catch(() => null);
  }
  return sharpPromise;
};

const ensureFont = () => {
  if (fontPromise) return fontPromise;
  fontPromise = (async () => {
    const BASE = typeof __dirname === 'string' ? __dirname : process.cwd();
    const localPaths = [
      path.join(BASE, 'fonts/TitilliumWeb-Black.ttf'),
      path.join(process.cwd(), 'fonts/TitilliumWeb-Black.ttf'),
      path.join(os.tmpdir(), 'TitilliumWeb-Black.ttf')
    ];

    for (const p of localPaths) {
      try {
        const st = await fsp.stat(p);
        if (st.size > 10000) {
          GlobalFonts.registerFromPath(p, FONT_NAME);
          return;
        }
      } catch {}
    }

    const fontUrls = [
      'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/titilliumweb/TitilliumWeb-Black.ttf',
      'https://raw.githubusercontent.com/google/fonts/main/ofl/titilliumweb/TitilliumWeb-Black.ttf',
      'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/anton/Anton-Regular.ttf'
    ];

    const tmpFont = path.join(os.tmpdir(), 'TitilliumWeb-Black.ttf');
    for (const url of fontUrls) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 10000) continue;
        await fsp.writeFile(tmpFont, buf);
        GlobalFonts.registerFromPath(tmpFont, FONT_NAME);
        return;
      } catch {}
    }
  })();
  return fontPromise;
};

ensureFont().catch(() => {});
getSharp();

const cp = (emoji) => {
  const out = [];
  for (const ch of emoji) {
    const c = ch.codePointAt(0);
    if (c !== 0xFE0F) out.push(c.toString(16));
  }
  return out.join('-');
};

const fetchEmoji = async (emoji) => {
  if (emojiCache.has(emoji)) return emojiCache.get(emoji);

  const code = cp(emoji);
  const codePad = code.split('-').map(c => c.padStart(4, '0')).join('-');
  const codeNoto = code.replace(/-/g, '_');
  const urls = [
    `https://cdn.jsdelivr.net/gh/googlefonts/noto-emoji@main/png/128/emoji_u${codeNoto}.png`,
    `https://cdn.jsdelivr.net/npm/emoji-datasource-google/img/google/64/${codePad}.png`,
    `https://emojicdn.elk.sh/${encodeURIComponent(emoji)}?style=google`
  ];

  try {
    const img = await Promise.any(urls.map(async (url) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(800) });
      if (!r.ok) throw new Error('bad status');
      return loadImage(Buffer.from(await r.arrayBuffer()));
    }));
    emojiCache.set(emoji, img);
    return img;
  } catch {
    emojiCache.set(emoji, null);
    return null;
  }
};

const split = (text) => {
  const s = String(text ?? '');
  const out = [];
  let last = 0, m;
  EMOJI_REGEX.lastIndex = 0;
  while ((m = EMOJI_REGEX.exec(s)) !== null) {
    if (m.index > last) out.push({ type: 'text', value: s.slice(last, m.index) });
    out.push({ type: 'emoji', value: m[0] });
    last = EMOJI_REGEX.lastIndex;
  }
  if (last < s.length) out.push({ type: 'text', value: s.slice(last) });
  return out;
};

const preload = async (texts) => {
  const set = new Set();
  for (const t of texts) {
    EMOJI_REGEX.lastIndex = 0;
    let m;
    while ((m = EMOJI_REGEX.exec(String(t ?? ''))) !== null) set.add(m[0]);
  }
  await Promise.all([ensureFont(), ...[...set].map(fetchEmoji)]);
};

const measureSeg = (ctx, seg, size) => {
  if (seg.type === 'emoji') {
    if (emojiCache.get(seg.value)) return size * EMOJI_SCALE;
    ctx.font = `900 ${size * EMOJI_SCALE}px ${FONT_EMOJI}`;
    return Math.max(size * EMOJI_SCALE * 0.9, ctx.measureText(seg.value).width);
  }
  ctx.font = `900 ${size}px ${FONT_MAIN}`;
  return ctx.measureText(seg.value).width;
};

const measureLine = (ctx, line, size) => {
  let w = 0;
  for (const seg of split(line)) w += measureSeg(ctx, seg, size);
  return w;
};

const greedyWrapPara = (ctx, words, maxW, size) => {
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (!line || measureLine(ctx, test, size) <= maxW) {
      line = test;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
};

const balancePara = (ctx, para, maxW, size) => {
  const words = para.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return words;

  const greedy = greedyWrapPara(ctx, words, maxW, size);
  if (greedy.length <= 1) return greedy;

  if (greedy.length === 2) {
    let best = greedy;
    let bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i).join(' ');
      const w1 = measureLine(ctx, l1, size);
      const w2 = measureLine(ctx, l2, size);
      if (w1 <= maxW && w2 <= maxW) {
        const diff = Math.abs(w1 - w2);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = [l1, l2];
        }
      }
    }
    return best;
  }

  const totalW = measureLine(ctx, words.join(' '), size);
  const targetW = Math.min(maxW, (totalW / greedy.length) * 1.08);
  const balanced = greedyWrapPara(ctx, words, targetW, size);
  if (balanced.length <= greedy.length) {
    let valid = true;
    for (const l of balanced) {
      if (measureLine(ctx, l, size) > maxW) {
        valid = false;
        break;
      }
    }
    if (valid) return balanced;
  }
  return greedy;
};

const wrap = (ctx, text, maxW, size) => {
  const lines = [];
  for (const para of String(text).split(/\r?\n/)) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    lines.push(...balancePara(ctx, para, maxW, size));
  }
  return lines;
};

const fit = (ctx, text, maxW, maxH, start, min) => {
  const LHF = 1.06;

  if (!text.includes('\n')) {
    const singleMin = Math.max(min, Math.round(start * 0.65));
    let size = start;
    while (size >= singleMin) {
      if (measureLine(ctx, text, size) <= maxW && size * LHF <= maxH) {
        return { size, lines: [text] };
      }
      const step = Math.max(2, Math.round(size * 0.05));
      if (size === singleMin) break;
      size = Math.max(singleMin, size - step);
    }
  }

  let size = start;
  let best = { size: min, lines: wrap(ctx, text, maxW, min) };

  while (size >= min) {
    const lines = wrap(ctx, text, maxW, size);
    const h = lines.length * size * LHF;
    let widest = 0;
    for (const l of lines) widest = Math.max(widest, measureLine(ctx, l, size));

    if (h <= maxH && widest <= maxW) return { size, lines };
    best = { size, lines };
    const step = Math.max(2, Math.round(size * 0.05));
    if (size === min) break;
    size = Math.max(min, size - step);
  }
  return best;
};

const draw = (ctx, text, pos, W, H) => {
  const str = String(text ?? '').trim();
  if (!str) return;
  const upper = str.toUpperCase();

  const padX = Math.round(W * 0.045);
  const padY = Math.round(H * 0.052);
  const maxW = W - padX * 2;
  const maxH = H * 0.25;

  const baseDim = Math.min(W, H);
  const startSize = Math.max(28, Math.round(baseDim / 7.2));
  const minSize = Math.max(15, Math.round(baseDim / 26));

  const { size, lines } = fit(ctx, upper, maxW, maxH, startSize, minSize);
  const LHF = 1.06;
  const lineH = size * LHF;
  const strokeW = Math.max(4, Math.round(size / 7.5));

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#ffffff';

  ctx.font = `900 ${size}px ${FONT_MAIN}`;
  const metrics = ctx.measureText('H');
  const capHeight = metrics.actualBoundingBoxAscent || size * 0.72;

  const blockH = (lines.length - 1) * lineH + capHeight;
  const startTopY = pos === 'top'
    ? padY + strokeW / 2
    : H - padY - strokeW / 2 - blockH;

  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]) continue;
    const baselineY = startTopY + capHeight + i * lineH;
    const centerY = baselineY - capHeight / 2;

    const segs = split(lines[i]);
    let totalW = 0;
    for (const s of segs) totalW += measureSeg(ctx, s, size);
    let x = (W - totalW) / 2;

    for (const seg of segs) {
      const w = measureSeg(ctx, seg, size);
      const cx = x + w / 2;
      if (seg.type === 'emoji') {
        const img = emojiCache.get(seg.value);
        const d = size * EMOJI_SCALE;
        if (img) {
          ctx.drawImage(img, Math.round(cx - d / 2), Math.round(centerY - d / 2), Math.round(d), Math.round(d));
        } else {
          ctx.font = `900 ${d}px ${FONT_EMOJI}`;
          ctx.textBaseline = 'middle';
          ctx.strokeText(seg.value, cx, centerY);
          ctx.fillText(seg.value, cx, centerY);
          ctx.textBaseline = 'alphabetic';
        }
      } else {
        ctx.font = `900 ${size}px ${FONT_MAIN}`;
        ctx.strokeText(seg.value, cx, baselineY);
        ctx.fillText(seg.value, cx, baselineY);
      }
      x += w;
    }
  }
  ctx.restore();
};

const IMAGE_FTYP_BRANDS = new Set([
  'avif', 'avis', 'heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'
]);

const detectMediaKind = (buffer) => {
  const isRiff = buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF';
  const isWebp = isRiff && buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (isWebp) {
    if (buffer.length >= 21 && buffer.subarray(12, 16).toString('ascii') === 'VP8X') {
      return (buffer[20] & 0x02) !== 0 ? 'animated_webp' : 'static_webp';
    }
    const hasAnim = buffer.includes(Buffer.from('ANIM')) || buffer.includes(Buffer.from('ANMF'));
    return hasAnim ? 'animated_webp' : 'static_webp';
  }

  const isGif = buffer.length >= 6 &&
    (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a');
  if (isGif) return 'gif';

  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
    return IMAGE_FTYP_BRANDS.has(brand) ? 'image' : 'video';
  }

  const isWebm = buffer.length >= 4 && buffer.subarray(0, 4).toString('hex') === '1a45dfa3';
  const isAvi = isRiff && buffer.subarray(8, 12).toString('ascii') === 'AVI ';
  const isFlv = buffer.length >= 4 && buffer.subarray(0, 4).toString('hex') === '464c5601';
  const isAsf = buffer.length >= 8 && buffer.subarray(0, 8).toString('hex') === '3026b2758e66cf11';
  const isMpegPs = buffer.length >= 4 && (
    buffer.subarray(0, 4).toString('hex') === '000001ba' ||
    buffer.subarray(0, 4).toString('hex') === '000001b3'
  );
  const isMpegTs = buffer.length >= 377 && buffer[0] === 0x47 && buffer[188] === 0x47 && buffer[376] === 0x47;
  if (isWebm || isAvi || isFlv || isAsf || isMpegPs || isMpegTs) return 'video';

  return 'image';
};

const runCmd = (cmd, args) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args);
  let out = '', err = '';
  p.stdout.on('data', d => out += d.toString());
  p.stderr.on('data', d => err += d.toString());
  p.on('error', reject);
  p.on('close', code => code === 0 ? resolve({ out, err }) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-300)}`)));
});

const fastAnimatedWebp = async (buffer, toptext, bottomtext) => {
  const sharp = await getSharp();
  if (!sharp) return null;

  try {
    const meta = await sharp(buffer, { animated: true, limitInputPixels: false }).metadata();
    const pages = meta.pages || 1;
    const W = meta.width || 0;
    const H = meta.pageHeight || (pages === 1 ? meta.height : 0);

    if (!W || !H || pages < 1 || pages > 60 || meta.height !== H * pages) {
      return null;
    }

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    draw(ctx, toptext, 'top', W, H);
    draw(ctx, bottomtext, 'bottom', W, H);
    const rawOverlay = Buffer.from(canvas.data());

    const overlays = Array.from({ length: pages }, (_, i) => ({
      input: rawOverlay,
      raw: { width: W, height: H, channels: 4 },
      left: 0,
      top: i * H
    }));

    for (const q of [55, 35, 20]) {
      const out = await sharp(buffer, { animated: true, limitInputPixels: false })
        .composite(overlays)
        .webp({ quality: q, effort: 0, loop: meta.loop ?? 0 })
        .toBuffer();
      if (out.length <= MAX_SIZE) return out;
    }
  } catch {}

  return null;
};

const convertAnimatedWebp = async (buffer, inFile, tmpDir) => {
  const gifFile = path.join(tmpDir, 'in.gif');

  const sharp = await getSharp();
  if (sharp) {
    try {
      await sharp(buffer, { animated: true, limitInputPixels: false })
        .gif({ effort: 1, dither: 0 })
        .toFile(gifFile);
      if (fs.existsSync(gifFile) && (await fsp.stat(gifFile)).size > 0) {
        return { type: 'file', path: gifFile };
      }
    } catch {}
  }

  for (const bin of ['magick', 'convert']) {
    try {
      await runCmd(bin, [inFile, '-coalesce', gifFile]);
      if (fs.existsSync(gifFile) && (await fsp.stat(gifFile)).size > 0) {
        return { type: 'file', path: gifFile };
      }
    } catch {}
  }

  try {
    const framesDir = path.join(tmpDir, 'frames');
    await fsp.mkdir(framesDir, { recursive: true });
    await runCmd('anim_dump', ['-folder', framesDir, inFile]);
    if (fs.existsSync(path.join(framesDir, 'dump_0000.png'))) {
      return { type: 'frames', path: path.join(framesDir, 'dump_%04d.png') };
    }
  } catch {}

  throw new Error(
    'FFmpeg tidak mendukung WebP animasi. Install salah satu: `npm i sharp`, `apt install imagemagick`, atau `apt install webp`.'
  );
};

const renderAnimatedWebp = async (source, overlayFile, tmpDir) => {
  const steps = [
    { q: 48, fps: 10, dim: 512 },
    { q: 32, fps: 8, dim: 320 },
    { q: 20, fps: 6, dim: 256 }
  ];

  let bestBuf = null;

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const outFile = path.join(tmpDir, `out_${i}.webp`);
    const ffArgs = ['-v', 'error', '-y', '-threads', '0'];

    if (source.type === 'frames') {
      ffArgs.push('-framerate', String(s.fps), '-i', source.path);
    } else {
      ffArgs.push('-t', String(MAX_VIDEO_DURATION), '-i', source.path);
    }

    const overlayFilter = s.dim < 512
      ? `[1:v]scale=${s.dim}:${s.dim}:flags=fast_bilinear[ov];`
      : '[1:v]null[ov];';

    ffArgs.push(
      '-i', overlayFile,
      '-filter_complex',
      `[0:v]fps=${s.fps},scale=${s.dim}:${s.dim}:force_original_aspect_ratio=decrease:flags=fast_bilinear,` +
      `pad=${s.dim}:${s.dim}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=rgba[bg];` +
      `${overlayFilter}[bg][ov]overlay=0:0`,
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-compression_level', '0',
      '-q:v', String(s.q),
      '-loop', '0',
      '-preset', 'default',
      '-an',
      '-vsync', '0',
      outFile
    );

    await runCmd('ffmpeg', ffArgs);

    if (fs.existsSync(outFile)) {
      const buf = await fsp.readFile(outFile);
      if (!bestBuf || buf.length < bestBuf.length) bestBuf = buf;
      if (buf.length <= MAX_SIZE) return buf;
    }
  }

  return bestBuf;
};

const compressImageBuffer = async (buffer) => {
  if (buffer.length <= MAX_SIZE) return buffer;

  const sharp = await getSharp();
  if (!sharp) return buffer;

  let bestBuf = buffer;
  for (const q of [70, 45, 25]) {
    const out = await sharp(buffer).webp({ quality: q, effort: 0 }).toBuffer();
    if (out.length < bestBuf.length) bestBuf = out;
    if (out.length <= MAX_SIZE) return out;
  }

  return bestBuf;
};

const probeMedia = async (filePath) => {
  const { out } = await runCmd('ffprobe', [
    '-v', 'error',
    '-print_format', 'json',
    '-show_streams',
    filePath
  ]);
  const info = JSON.parse(out || '{}');
  const streams = Array.isArray(info.streams) ? info.streams : [];
  const v = streams.find(s => s.codec_type === 'video');
  const hasAudio = streams.some(s => s.codec_type === 'audio');
  let width = v?.width || 0;
  let height = v?.height || 0;
  const sideData = Array.isArray(v?.side_data_list) ? v.side_data_list : [];
  const rotSide = sideData.find(d => typeof d.rotation === 'number');
  const rotTag = v?.tags?.rotate ? Number(v.tags.rotate) : (rotSide?.rotation || 0);
  if (Math.abs(rotTag) === 90 || Math.abs(rotTag) === 270) {
    [width, height] = [height, width];
  }
  return { width, height, hasAudio };
};

const fitDimensions = (w, h, maxSide, requireEven = false) => {
  let outW = Math.max(2, Math.round(w || 512));
  let outH = Math.max(2, Math.round(h || 512));
  const longest = Math.max(outW, outH);
  if (longest > maxSide) {
    const scale = maxSide / longest;
    outW = Math.max(2, Math.round(outW * scale));
    outH = Math.max(2, Math.round(outH * scale));
  }
  if (requireEven) {
    outW = Math.max(2, outW - (outW % 2));
    outH = Math.max(2, outH - (outH % 2));
  }
  return { width: outW, height: outH };
};

const renderVideoMp4 = async (buffer, toptext, bottomtext) => {
  const tmpDir = await fsp.mkdtemp(path.join(TMP_BASE, 'cmeme-mp4-'));
  const inFile = path.join(tmpDir, 'in.video');
  const overlayFile = path.join(tmpDir, 'overlay.png');
  const outFile = path.join(tmpDir, 'out.mp4');

  try {
    await fsp.writeFile(inFile, buffer);
    const { width, height, hasAudio } = await probeMedia(inFile);
    if (!width || !height) throw new Error('Gagal membaca dimensi video');

    const dims = fitDimensions(width, height, 1280, true);
    const canvas = createCanvas(dims.width, dims.height);
    const ctx = canvas.getContext('2d');
    draw(ctx, toptext, 'top', dims.width, dims.height);
    draw(ctx, bottomtext, 'bottom', dims.width, dims.height);
    await fsp.writeFile(overlayFile, canvas.toBuffer('image/png'));

    const ffArgs = [
      '-v', 'error', '-y', '-threads', '0',
      '-i', inFile,
      '-i', overlayFile,
      '-filter_complex',
      `[0:v]scale=${dims.width}:${dims.height}:flags=lanczos[bg];[bg][1:v]overlay=0:0:format=auto,format=yuv420p[v]`,
      '-map', '[v]'
    ];

    if (hasAudio) {
      ffArgs.push('-map', '0:a:0?', '-c:a', 'aac', '-b:a', '128k');
    } else {
      ffArgs.push('-an');
    }

    ffArgs.push(
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '23',
      '-movflags', '+faststart',
      outFile
    );

    await runCmd('ffmpeg', ffArgs);
    const outBuf = await fsp.readFile(outFile);
    return { buffer: outBuf, isAnimated: true, hasAudio, mime: 'video/mp4', ext: 'mp4' };
  } finally {
    fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
};

const renderGif = async (buffer, toptext, bottomtext) => {
  const tmpDir = await fsp.mkdtemp(path.join(TMP_BASE, 'cmeme-gif-'));
  const inFile = path.join(tmpDir, 'in.gif');
  const overlayFile = path.join(tmpDir, 'overlay.png');
  const outFile = path.join(tmpDir, 'out.gif');

  try {
    await fsp.writeFile(inFile, buffer);
    let width = 0;
    let height = 0;
    try {
      const info = await probeMedia(inFile);
      width = info.width;
      height = info.height;
    } catch {}
    if (!width || !height) {
      const img = await loadImage(buffer);
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
    }

    const dims = fitDimensions(width, height, 640, false);
    const canvas = createCanvas(dims.width, dims.height);
    const ctx = canvas.getContext('2d');
    draw(ctx, toptext, 'top', dims.width, dims.height);
    draw(ctx, bottomtext, 'bottom', dims.width, dims.height);
    await fsp.writeFile(overlayFile, canvas.toBuffer('image/png'));

    const ffArgs = [
      '-v', 'error', '-y', '-threads', '0',
      '-i', inFile,
      '-i', overlayFile,
      '-filter_complex',
      `[0:v]scale=${dims.width}:${dims.height}:flags=lanczos,format=rgba[bg];` +
      `[bg][1:v]overlay=0:0:format=auto,split[s0][s1];` +
      `[s0]palettegen=stats_mode=full[p];` +
      `[s1][p]paletteuse=dither=bayer:bayer_scale=5`,
      '-loop', '0',
      outFile
    ];

    await runCmd('ffmpeg', ffArgs);
    const outBuf = await fsp.readFile(outFile);
    return { buffer: outBuf, isAnimated: true, hasAudio: false, mime: 'image/gif', ext: 'gif' };
  } finally {
    fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
};

export async function crememe(input, toptext = '', bottomtext = '') {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input ?? []);
  if (!buffer.length) throw new Error('buffer kosong');

  await preload([toptext, bottomtext]);
  const kind = detectMediaKind(buffer);

  if (kind === 'video') {
    return renderVideoMp4(buffer, toptext, bottomtext);
  }

  if (kind === 'gif') {
    return renderGif(buffer, toptext, bottomtext);
  }

  if (kind === 'animated_webp') {
    const direct = await fastAnimatedWebp(buffer, toptext, bottomtext);
    if (direct) return { buffer: direct, isAnimated: true, hasAudio: false, mime: 'image/webp', ext: 'webp' };

    const tmpDir = await fsp.mkdtemp(path.join(TMP_BASE, 'cmeme-'));
    const inFile = path.join(tmpDir, 'in.webp');
    const overlayFile = path.join(tmpDir, 'overlay.png');

    const canvas = createCanvas(512, 512);
    const ctx = canvas.getContext('2d');
    draw(ctx, toptext, 'top', 512, 512);
    draw(ctx, bottomtext, 'bottom', 512, 512);

    await Promise.all([
      fsp.writeFile(inFile, buffer),
      fsp.writeFile(overlayFile, canvas.toBuffer('image/png'))
    ]);

    try {
      const source = await convertAnimatedWebp(buffer, inFile, tmpDir);
      const finalBuf = await renderAnimatedWebp(source, overlayFile, tmpDir);
      return { buffer: finalBuf, isAnimated: true, hasAudio: false, mime: 'image/webp', ext: 'webp' };
    } finally {
      fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const img = await loadImage(buffer);
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  const dims = fitDimensions(W, H, 1600, false);

  const canvas = createCanvas(dims.width, dims.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, dims.width, dims.height);
  draw(ctx, toptext, 'top', dims.width, dims.height);
  draw(ctx, bottomtext, 'bottom', dims.width, dims.height);

  if (kind === 'static_webp') {
    let webpBuf;
    try {
      webpBuf = canvas.toBuffer('image/webp');
    } catch {
      const sharp = await getSharp();
      if (!sharp) throw new Error('Gagal encode WebP');
      webpBuf = await sharp(Buffer.from(canvas.data()), {
        raw: { width: dims.width, height: dims.height, channels: 4 }
      }).webp({ quality: 85, effort: 0 }).toBuffer();
    }
    const finalBuf = await compressImageBuffer(webpBuf);
    return { buffer: finalBuf, isAnimated: false, hasAudio: false, mime: 'image/webp', ext: 'webp' };
  }

  const pngBuf = canvas.toBuffer('image/png');
  return { buffer: pngBuf, isAnimated: false, hasAudio: false, mime: 'image/png', ext: 'png' };
}

export { preload };
export default crememe;

