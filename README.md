# cmeme

Create memes from images, GIFs, animated WebP, and videos (preserving audio) with outlined top/bottom text, color emoji support, and automatic format detection.

## Install

```bash
npm i cmeme@github:shikakuiyayn2477/cmeme
```

### Requirements

- Node.js >= 18
- `ffmpeg` and `ffprobe` installed in `PATH` (required for video and GIF processing)

## Usage

### ESM / TypeScript

```js
import fs from 'fs';
import cmeme from 'cmeme';

const buffer = fs.readFileSync('input.mp4');
const { buffer: out, ext, mime, isAnimated, hasAudio } = await cmeme(
  buffers,
  'TOP TEXT',
  'BOTTOM TEXT 😂'
);

fs.writeFileSync(`output.${ext}`, out);
```

### CommonJS

```js
const fs = require('fs');
const cmeme = require('cmeme');

(async () => {
  const buffer = fs.readFileSync('input.jpg');
  const { buffer: out, ext } = await cmeme(buffer, 'TOP TEXT', 'BOTTOM TEXT');
  fs.writeFileSync(`output.${ext}`, out);
})();
```

## Output Formats (Auto-Detected)

| Input | Outputs | MIME | Notes |
| --- | --- | --- | --- |
| Video (`mp4`, `mov`, `webm`, `mkv`, `avi`, `flv`, etc.) | `.mp4` | `video/mp4` | Keeps audio (`aac`) if present |
| GIFs | `.gif` | `image/gif` | Preserves animation |
| WebP (static/animated) | `.webp` | `image/webp` | Stays WebP |
| Other images (`png`, `jpg`, `avif`, `heic`, etc.) | `.png` | `image/png` | Full aspect ratio |
