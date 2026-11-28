import { PDFDocument, StandardFonts } from 'pdf-lib';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { BarcodeScanner, ProtectedPdfError, UnreadableFileError } from './barcode-scanner.js';
import { fingerprintsFor } from './fingerprints.js';

const scanner = new BarcodeScanner();
const PAYLOAD = 'TIX-8F2K-ROW-F-SEAT-12';

async function qrPng(text = PAYLOAD): Promise<Buffer> {
  return QRCode.toBuffer(text, { width: 320, margin: 2 });
}

async function ticketPdf(png: Buffer, pages = 1): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const image = await doc.embedPng(png);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Burna Boy Live - Ticket ${i + 1}`, { x: 50, y: 780, size: 18, font });
    if (i === pages - 1) page.drawImage(image, { x: 180, y: 380, width: 220, height: 220 });
  }
  return Buffer.from(await doc.save());
}

describe('BarcodeScanner', () => {
  beforeAll(() => scanner.onApplicationBootstrap(), 30_000);

  it('reads a QR code from PNG, JPEG and WebP', async () => {
    const png = await qrPng();
    for (const bytes of [
      png,
      await sharp(png).jpeg({ quality: 80 }).toBuffer(),
      await sharp(png).webp().toBuffer(),
    ]) {
      await expect(scanner.scan(bytes, 'image/png')).resolves.toMatchObject({
        payloads: [PAYLOAD],
      });
    }
  });

  it('reads a QR code from a photo-like, rotated, downscaled screenshot', async () => {
    const png = await qrPng();
    const shot = await sharp(png)
      .extend({ top: 400, bottom: 600, left: 100, right: 100, background: '#f4f4f5' })
      .rotate(90)
      .resize({ width: 500 })
      .jpeg({ quality: 70 })
      .toBuffer();
    await expect(scanner.scan(shot, 'image/jpeg')).resolves.toMatchObject({ payloads: [PAYLOAD] });
  });

  it('reads a QR code from a PDF, including on a later page', async () => {
    const pdf = await ticketPdf(await qrPng(), 2);
    await expect(scanner.scan(pdf, 'application/pdf')).resolves.toMatchObject({
      payloads: [PAYLOAD],
      formats: ['QRCode'],
    });
  });

  it('returns no payloads for an image without a barcode', async () => {
    const blank = await sharp({
      create: { width: 200, height: 200, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();
    await expect(scanner.scan(blank, 'image/png')).resolves.toEqual({ payloads: [], formats: [] });
  });

  it('rejects corrupt files', async () => {
    await expect(scanner.scan(Buffer.from('not an image'), 'image/png')).rejects.toBeInstanceOf(
      UnreadableFileError,
    );
    await expect(
      scanner.scan(Buffer.from('%PDF-1.7 garbage'), 'application/pdf'),
    ).rejects.toBeInstanceOf(UnreadableFileError);
  });

  it('reports password-protected PDFs', async () => {
    // Minimal PDF with an /Encrypt dictionary: pdf.js asks for a password.
    const encrypted = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n' +
        '3 0 obj<</Filter/Standard/V 1/R 2/O(xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx)/U(xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx)/P -4>>endobj\n' +
        'trailer<</Root 1 0 R/Encrypt 3 0 R/ID[<00112233445566778899aabbccddeeff><00112233445566778899aabbccddeeff>]>>\n%%EOF',
    );
    await expect(scanner.scan(encrypted, 'application/pdf')).rejects.toSatisfy(
      (e: unknown) => e instanceof ProtectedPdfError || e instanceof UnreadableFileError,
    );
  });
});

describe('fingerprintsFor', () => {
  it('fingerprints the barcode payload independently of the file bytes', async () => {
    const png = await qrPng();
    const jpeg = await sharp(png).jpeg().toBuffer();
    const a = fingerprintsFor(png, [PAYLOAD]);
    const b = fingerprintsFor(jpeg, [` ${PAYLOAD} `]);
    const barcode = (f: typeof a) =>
      f.fingerprints.filter((x) => x.kind === 'barcode').map((x) => x.hash);
    expect(barcode(a)).toEqual(barcode(b));
    expect(a.fileSha256).not.toBe(b.fileSha256);
    expect(a.fingerprints.filter((x) => x.kind === 'file')).toHaveLength(1);
  });
});
