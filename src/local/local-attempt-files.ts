import { link, mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { uploadReferenceV1Schema } from '../contracts/schemas/upload-reference-v1.schema';
import type { UploadReferenceV1 } from '../contracts/types/upload-reference-v1.type';
import type { AttemptFiles, OutputFormat } from '../interfaces/attempt-files.interface';

const formatByte: Record<OutputFormat, number> = { ',': 44, ';': 59, PNG: 80, JPEG: 74 };

async function readIfExists(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

export class LocalAttemptFiles implements AttemptFiles {
  private readonly fixturePaths: ReadonlyMap<string, string>;

  constructor(
    private readonly outputDirectory: string,
    fixtures: ReadonlyMap<string, string> = new Map(),
  ) {
    this.fixturePaths = new Map(
      Array.from(fixtures, ([uploadId, path]) => [
        uploadReferenceV1Schema.parse({ upload_id: uploadId }).upload_id.toLowerCase(),
        path,
      ]),
    );
  }

  async readInput(input: UploadReferenceV1): Promise<Uint8Array> {
    const id = uploadReferenceV1Schema.parse(input).upload_id.toLowerCase();
    const path = this.fixturePaths.get(id);
    if (path) return readFile(path);
    const previous = await this.readLegacyOutput(id);
    if (previous) return previous.content;
    const output = await readFile(join(this.outputDirectory, id + '.output'));
    if (!Object.values(formatByte).some((byte) => byte === output[0]))
      throw new Error('Stored output has an unknown format');
    return output.subarray(1);
  }

  async registerOutput(attemptId: string, content: Uint8Array, format: OutputFormat = ','): Promise<UploadReferenceV1> {
    const output = uploadReferenceV1Schema.parse({ upload_id: attemptId.toLowerCase() });
    if (this.fixturePaths.has(output.upload_id)) throw new Error('Attempt output ID conflicts with an input fixture');

    const previous = await this.readLegacyOutput(output.upload_id);
    if (previous) {
      const expected = format === ',' || format === ';' ? 'CSV' : format;
      if (previous.format !== expected || Buffer.compare(content, previous.content) !== 0) {
        throw new Error('Attempt already has a different registered output');
      }
      return output;
    }

    await mkdir(this.outputDirectory, { recursive: true });
    const stagingDirectory = await mkdtemp(join(this.outputDirectory, '.pending-'));
    const stagedFile = join(stagingDirectory, 'output');
    const registeredFile = join(this.outputDirectory, output.upload_id + '.output');
    // Keep the format marker and the bytes in the same atomic publication.
    const record = Buffer.concat([Buffer.from([formatByte[format]]), content]);
    try {
      await writeFile(stagedFile, record);
      try {
        await link(stagedFile, registeredFile);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
        if (Buffer.compare(await readFile(registeredFile), record) !== 0) {
          throw new Error('Attempt already has a different registered output', { cause: error });
        }
      }
    } finally {
      await rm(stagedFile, { force: true });
      await rmdir(stagingDirectory);
    }
    return output;
  }

  private async readLegacyOutput(id: string): Promise<{ format: 'CSV' | 'PNG' | 'JPEG'; content: Buffer } | null> {
    const [csv, image] = await Promise.all([
      readIfExists(join(this.outputDirectory, id + '.csv')),
      readIfExists(join(this.outputDirectory, id + '.image')),
    ]);
    if (csv && image) throw new Error('Legacy output ID is ambiguous');
    if (csv) return { format: 'CSV', content: csv };
    if (image?.[0] === 137) return { format: 'PNG', content: image };
    if (image?.[0] === 255) return { format: 'JPEG', content: image };
    if (image) throw new Error('Legacy image output has an unknown format');
    return null;
  }
}
