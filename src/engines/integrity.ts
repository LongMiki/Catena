/**
 * Shared CRC32 helper.
 *
 * Used for two different jobs:
 * - `backup.ts` writes per-entry checksums into `integrity.json` so a corrupted
 *   ZIP is rejected before it can overwrite local data.
 * - `compiler.ts` signs each frozen Release with the hash of its own HTML so a
 *   tampered or truncated release is detected on download and on restore.
 *
 * This is a corruption check, not a cryptographic signature: release safety is
 * enforced by the structural whitelist in `assertStaticRelease`.
 */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  return value;
});

export function crc32(input: string | Uint8Array): number {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let value = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) {
    value = (value >>> 8) ^ CRC_TABLE[(value ^ bytes[index]) & 0xff];
  }
  return (value ^ 0xffffffff) >>> 0;
}

export function crc32Hex(input: string | Uint8Array): string {
  return crc32(input).toString(16).padStart(8, '0');
}
