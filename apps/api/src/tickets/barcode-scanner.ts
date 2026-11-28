import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import sharp from 'sharp';
import { readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';

export interface ScanResult {
  /** Distinct decoded payloads. */
  payloads: string[];
  formats: string[];
}

export class UnreadableFileError extends Error {}
export class ProtectedPdfError extends Error {}

type ReaderInput = Parameters<typeof readBarcodes>[0];

const MAX_DIMENSION = 2400;
const MAX_PDF_PAGES = 3;
const READER: ReaderOptions = {
  tryHarder: true,
  tryRotate: true,
  tryInvert: true,
  tryDownscale: true,
  maxNumberOfSymbols: 8,
};

/**
 * Decodes barcodes (QR, PDF417, Aztec, Data Matrix, 1D) from ticket images and PDFs.
 * CPU-bound; fine at upload volumes for now. Move to a worker queue if it shows in latency.
 */
@Injectable()
export class BarcodeScanner implements OnApplicationBootstrap {
  private readonly logger = new Logger(BarcodeScanner.name);

  /** Loads the WASM module at boot so the first upload doesn't pay ~1s for it. */
  async onApplicationBootstrap(): Promise<void> {
    await readBarcodes(new ImageData(1, 1) as unknown as ReaderInput).catch((error: unknown) =>
      this.logger.warn(`Barcode reader warm-up failed: ${String(error)}`),
    );
  }

  async scan(bytes: Buffer, contentType: string): Promise<ScanResult> {
    const images =
      contentType === 'application/pdf'
        ? await this.renderPdf(bytes)
        : [await this.decodeImage(bytes)];
    const payloads = new Set<string>();
    const formats = new Set<string>();
    for (const image of images) {
      const results = await readBarcodes(image as unknown as ReaderInput, READER);
      for (const r of results) {
        if (!r.isValid) continue;
        const payload = r.text || Buffer.from(r.bytes).toString('hex');
        if (!payload) continue;
        payloads.add(payload);
        formats.add(r.format);
      }
    }
    return { payloads: [...payloads], formats: [...formats] };
  }

  private async decodeImage(bytes: Buffer): Promise<ImageData> {
    try {
      const { data, info } = await sharp(bytes, { limitInputPixels: 60_000_000 })
        .rotate() // honour EXIF orientation (phone photos)
        .resize({
          width: MAX_DIMENSION,
          height: MAX_DIMENSION,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return new ImageData(
        new Uint8ClampedArray(data.buffer, data.byteOffset, data.length),
        info.width,
        info.height,
      );
    } catch (error) {
      throw new UnreadableFileError(error instanceof Error ? error.message : String(error));
    }
  }

  private async renderPdf(bytes: Buffer): Promise<ImageData[]> {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      useSystemFonts: false,
      disableFontFace: true,
      enableXfa: false,
      verbosity: 0,
    });
    let doc;
    try {
      doc = await task.promise;
    } catch (error) {
      await task.destroy();
      if (error instanceof Error && error.name === 'PasswordException')
        throw new ProtectedPdfError();
      throw new UnreadableFileError(error instanceof Error ? error.message : String(error));
    }
    try {
      const pages: ImageData[] = [];
      for (let n = 1; n <= Math.min(doc.numPages, MAX_PDF_PAGES); n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(3, MAX_DIMENSION / Math.max(base.width, base.height));
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        // @napi-rs/canvas implements the subset of the DOM canvas API pdf.js uses in Node.
        await page.render({ canvas, canvasContext: context, viewport } as unknown as Parameters<
          typeof page.render
        >[0]).promise;
        pages.push(context.getImageData(0, 0, canvas.width, canvas.height));
      }
      return pages;
    } catch (error) {
      throw new UnreadableFileError(error instanceof Error ? error.message : String(error));
    } finally {
      await task.destroy();
    }
  }
}
