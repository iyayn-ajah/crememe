# crememe

Create memes from images, GIFs, animated WebP, and videos (preserving audio) with outlined top/bottom text, color emoji support, and automatic format detection.

## Install

```bash
npm i crememe
```

### Requirements

- Node.js >= 18
- `ffmpeg` and `ffprobe` installed in `PATH` (required for video and GIF processing)

## Usage

### ESM / TypeScript

```js
import fs from 'fs';
import crememe from 'crememe';

const buffer = fs.readFileSync('input.mp4');
const res = await crememe(buffer, "TOP TEXT", "BOTTOM TEXT");

fs.writeFileSync(`output.mp4`, res.buffer);
```
##### Output Example
```
{
  buffer: <Buffer 00 00 00 20 66 74 79 70 69 73 6f 6d 00 00 02 00 69 73 6f 6d 69 73 6f 32 61 76 63 31 6d 70 34 31 00 00 0f d0 6d 6f 6f 76 00 00 00 6c 6d 76 68 64 00 00 ... 199689 more bytes>,
  isAnimated: true,
  hasAudio: true,
  mime: 'video/mp4',
  ext: 'mp4'
}
```

### CommonJS

```js
const fs = require('fs');
const crememe = require('crememe');

(async () => {
  const buffer = fs.readFileSync('input.png');
const res = await crememe(buffer, "TOP TEXT", "BOTTOM TEXT");

fs.writeFileSync(`output.png`, res.buffer);
})();
```
##### Output Example
```
{
  buffer: <Buffer 89 50 4e 47 0d 0a 1a 0a 00 00 00 0d 49 48 44 52 00 00 06 40 00 00 04 ae 08 06 00 00 00 9a dd e5 7c 00 00 00 04 73 42 49 54 08 08 08 08 7c 08 64 88 00 ... 2303038 more bytes>,
  isAnimated: false,
  hasAudio: false,
  mime: 'image/png',
  ext: 'png'
}
```

## Output Formats (Auto-Detected)

| Input | Outputs | MIME | Notes |
| --- | --- | --- | --- |
| Video (`mp4`, `mov`, `webm`, `mkv`, `avi`, `flv`, etc.) | `.mp4` | `video/mp4` | Keeps audio (`aac`) if present |
| GIFs | `.gif` | `image/gif` | Preserves animation |
| WebP (static/animated) | `.webp` | `image/webp` | Stays WebP |
| Other images (`png`, `jpg`, `avif`, `heic`, etc.) | `.png` | `image/png` | Full aspect ratio |
