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

### Output Example
```json
{
  buffer: "<Buffer 89 50 4e 47 ... 2303038 more bytes>",
  isAnimated: false,
  hasAudio: false,
  mime: "image/png",
  ext: "png"
}
```

## Output Formats (Auto-Detected)

| Input | Outputs | MIME | Notes |
| --- | --- | --- | --- |
| Video (`mp4`, `mov`, `webm`, `mkv`, `avi`, `flv`, etc.) | `.mp4` | `video/mp4` | Keeps audio (`aac`) if present |
| GIFs | `.gif` | `image/gif` | Preserves animation |
| WebP (static/animated) | `.webp` | `image/webp` | Stays WebP |
| Other images (`png`, `jpg`, `avif`, `heic`, etc.) | `.png` | `image/png` | Full aspect ratio |
