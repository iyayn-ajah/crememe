declare function crememe(
  buffer: Buffer | Uint8Array,
  toptext?: string,
  bottomtext?: string
): Promise<crememe.CrememeResult>;

declare namespace crememe {
  interface CrememeResult {
    buffer: Buffer;
    isAnimated: boolean;
    hasAudio: boolean;
    mime: 'video/mp4' | 'image/gif' | 'image/webp' | 'image/png';
    ext: 'mp4' | 'gif' | 'webp' | 'png';
  }
  function preload(texts: string[]): Promise<void>;
  export { crememe };
}

export = crememe;
