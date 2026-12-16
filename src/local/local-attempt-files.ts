import { link, mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { uploadReferenceV1Schema } from '../contracts/schemas/upload-reference-v1.schema';
import type { UploadReferenceV1 } from '../contracts/types/upload-reference-v1.type';
import type { AttemptFiles } from '../interfaces/attempt-files.interface';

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

  readInput(input: UploadReferenceV1): Promise<Uint8Array> {
    const id = uploadReferenceV1Schema.parse(input).upload_id.toLowerCase();

    return readFile(this.fixturePaths.get(id) ?? join(this.outputDirectory, id + '.csv'));
  }

  async registerOutput(attemptId: string, content: Uint8Array): Promise<UploadReferenceV1> {
    const output = uploadReferenceV1Schema.parse({ upload_id: attemptId.toLowerCase() });

    if (this.fixturePaths.has(output.upload_id)) {
      throw new Error('Attempt output ID conflicts with an input fixture');
    }

    await mkdir(this.outputDirectory, { recursive: true });
    const stagingDirectory = await mkdtemp(join(this.outputDirectory, '.pending-'));
    const stagedCsv = join(stagingDirectory, 'output.csv');
    const registeredCsv = join(this.outputDirectory, output.upload_id + '.csv');

    try {
      await writeFile(stagedCsv, content);

      try {
        // Publish the complete file without replacing an earlier result from the same attempt.
        await link(stagedCsv, registeredCsv);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
          throw error;
        }

        if (Buffer.compare(await readFile(registeredCsv), content) !== 0) {
          throw new Error('Attempt already has a different registered output', { cause: error });
        }
      }
    } finally {
      await rm(stagedCsv, { force: true });
      await rmdir(stagingDirectory);
    }

    return output;
  }
}
