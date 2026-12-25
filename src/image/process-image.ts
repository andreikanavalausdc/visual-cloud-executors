import sharp from 'sharp';

import type { AttemptErrorV1 } from '../contracts/types/attempt-error-v1.type';
import type { AttemptJobV1 } from '../contracts/types/attempt-job-v1.type';
import { maxOutputBytes } from '../uploads/constants/uploads.constants';
import { inspectPng } from './inspect-png.helper';
import { resizedDimensions } from './resized-dimensions.helper';

type ImageJob = Extract<AttemptJobV1, { input_kind: 'IMAGE' }>;
type ImageResult =
  { outcome: 'SUCCEEDED'; content: Buffer; format: 'PNG' | 'JPEG' } | { outcome: 'FAILED'; error: AttemptErrorV1 };

const maxJpegSide = 65_500;
const invalidInput: ImageResult = {
  outcome: 'FAILED',
  error: { code: 'INPUT_IMAGE_INVALID', message: 'Invalid or unsupported image' },
};

function invalidOutput(message: string): ImageResult {
  return { outcome: 'FAILED', error: { code: 'OUTPUT_INVALID', message } };
}

export async function processImage(job: ImageJob, input: Uint8Array): Promise<ImageResult> {
  if (!input.byteLength || input.byteLength > maxOutputBytes) return invalidInput;
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!jpeg && inspectPng(bytes) !== 'STATIC') return invalidInput;

  const image = sharp(bytes, { limitInputPixels: 20_000_000, failOn: 'warning' });
  const metadata = await image.metadata().catch(() => null);
  if (!metadata || metadata.format !== (jpeg ? 'jpeg' : 'png') || (metadata.pages ?? 1) !== 1) return invalidInput;

  const oriented = image.autoOrient().toColourspace('srgb');
  const target =
    job.operation_code === 'resize' ? resizedDimensions(metadata.autoOrient, job.parameters) : metadata.autoOrient;
  if (job.operation_code === 'resize') {
    // The target already preserves aspect ratio. Avoid a second codec-specific rounding step.
    oriented.resize({ ...target, fit: 'fill', withoutEnlargement: true, kernel: 'lanczos3' });
  }

  const output: Extract<ImageJob, { operation_code: 'export' }>['parameters'] =
    job.operation_code === 'export' ? job.parameters : { format: 'PNG' };
  if (output.format === 'JPEG') {
    if (target.width > maxJpegSide || target.height > maxJpegSide) {
      return invalidOutput('JPEG dimensions exceed the encoder limit');
    }
    oriented.flatten({ background: '#ffffff' }).jpeg({ quality: output.quality, chromaSubsampling: '4:4:4' });
  } else {
    oriented.png({ compressionLevel: 6 });
  }

  try {
    const { data, info } = await oriented.toBuffer({ resolveWithObject: true });
    if (info.width !== target.width || info.height !== target.height || info.format !== output.format.toLowerCase()) {
      return invalidOutput('Unexpected image dimensions or format');
    }
    if (data.length > maxOutputBytes) return invalidOutput('Image output exceeds platform limits');
    return { outcome: 'SUCCEEDED', content: data, format: info.format === 'jpeg' ? 'JPEG' : 'PNG' };
  } catch (error) {
    if (
      error instanceof Error &&
      /pngload|jpegload|corrupt|truncated|premature|VipsJpeg|VipsPng/i.test(error.message)
    ) {
      return invalidInput;
    }
    if (error instanceof Error && /pngsave|jpegsave|too large for the .* format/i.test(error.message)) {
      return invalidOutput('Image could not be encoded');
    }
    throw error;
  }
}
