export interface CrememeResult {
  buffer: Buffer;
  isAnimated: boolean;
  hasAudio: boolean;
  mime: 'video/mp4' | 'image/gif' | 'image/webp' | 'image/png';
  ext: 'mp4' | 'gif' | 'webp' | 'png';
}

export function preload(texts: string[]): Promise<void>;

export function crememe(
  buffer: Buffer | Uint8Array,
  toptext?: string,
  bottomtext?: string
): Promise<CrememeResult>;

export default crememe;
