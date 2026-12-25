import { uploadReferenceV1Schema } from '../contracts/schemas/upload-reference-v1.schema';
import type { UploadReferenceV1 } from '../contracts/types/upload-reference-v1.type';
import type { AttemptFiles, OutputFormat } from '../interfaces/attempt-files.interface';
import { maxOutputBytes, readInputTimeoutMs, registerOutputTimeoutMs } from './constants/uploads.constants';
import type { UploadsConfig } from './contracts/uploads-config.interface';
import { FileTransferRejected } from './exceptions/file-transfer-rejected.exception';

export class HttpAttemptFiles implements AttemptFiles {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  constructor(
    config: UploadsConfig,
    private readonly ownerId: string,
  ) {
    this.baseUrl = config.UPLOADS_ORIGIN + '/internal/v1';
    // Processing can outlive an idle Uploads socket before the next request.
    this.headers = { Authorization: 'Bearer ' + config.UPLOADS_INTERNAL_TOKEN, Connection: 'close' };
  }

  async readInput(input: UploadReferenceV1): Promise<Uint8Array> {
    const response = await fetch(`${this.baseUrl}/uploads/${input.upload_id}?owner_id=${this.ownerId}`, {
      headers: this.headers,
      signal: AbortSignal.timeout(readInputTimeoutMs),
      redirect: 'error',
    });

    if (!response.ok) {
      await response.body?.cancel();

      if (response.status === 404 || response.status === 410) {
        throw new FileTransferRejected('INPUT_UNAVAILABLE', 'Attempt input is unavailable');
      }

      throw new Error('Attempt input could not be read');
    }

    return new Uint8Array(await response.arrayBuffer());
  }

  async registerOutput(attemptId: string, content: Uint8Array, format: OutputFormat = ','): Promise<UploadReferenceV1> {
    if (content.byteLength > maxOutputBytes) {
      throw new FileTransferRejected('OUTPUT_INVALID', 'File output exceeds 10 MiB');
    }

    const body = new FormData();

    body.set('owner_id', this.ownerId);
    if (format === 'JPEG' || format === 'PNG') {
      body.set('image_format', format);
      const jpeg = format === 'JPEG';
      body.set(
        'file',
        new Blob([Buffer.from(content)], { type: jpeg ? 'image/jpeg' : 'image/png' }),
        jpeg ? 'output.jpg' : 'output.png',
      );
    } else {
      body.set('delimiter', format);
      body.set('file', new Blob([Buffer.from(content)], { type: 'text/csv' }), 'output.csv');
    }

    const response = await fetch(`${this.baseUrl}/attempts/${attemptId}/output`, {
      method: 'POST',
      headers: this.headers,
      body,
      signal: AbortSignal.timeout(registerOutputTimeoutMs),
      redirect: 'error',
    });

    if (!response.ok) {
      await response.body?.cancel();

      if (response.status === 413 || response.status === 415 || response.status === 422) {
        throw new FileTransferRejected('OUTPUT_INVALID', 'File output was rejected by Uploads');
      }

      throw new Error('Attempt output could not be registered');
    }

    return uploadReferenceV1Schema.parse(await response.json());
  }
}
