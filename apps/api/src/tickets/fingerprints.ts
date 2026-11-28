import { createHash } from 'node:crypto';

export interface Fingerprint {
  kind: 'barcode' | 'file';
  hash: string;
}

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

/**
 * The same ticket re-saved, screenshotted or re-encoded keeps its barcode payload, so the payload
 * is the primary fingerprint. The file hash catches byte-identical re-uploads of unreadable files.
 */
export function fingerprintsFor(
  bytes: Buffer,
  payloads: string[],
): { fileSha256: string; fingerprints: Fingerprint[] } {
  const fileSha256 = sha256(bytes);
  const barcode = [...new Set(payloads.map((p) => p.trim()).filter(Boolean))].map((p) => ({
    kind: 'barcode' as const,
    hash: sha256(`barcode:${p}`),
  }));
  return {
    fileSha256,
    fingerprints: [{ kind: 'file', hash: sha256(`file:${fileSha256}`) }, ...barcode],
  };
}
