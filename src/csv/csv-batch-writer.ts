import { stringify } from 'csv-stringify/sync';

import { maxBatchSize } from './constants/csv.constants';
import type { CsvDelimiter } from './contracts/types/csv-delimiter.type';

export class CsvBatchWriter {
  private readonly chunks: Buffer[] = [];
  private readonly batch: string[][] = [];
  private batchSize = 0;

  constructor(private readonly delimiter: CsvDelimiter) {}

  append(record: string[]): void {
    this.batch.push(record);
    this.batchSize += record.reduce((size, field) => size + field.length + 1, 1);

    if (this.batchSize >= maxBatchSize) {
      this.flush();
    }
  }

  finish(): Uint8Array {
    this.flush();

    return Buffer.concat(this.chunks);
  }

  private flush(): void {
    if (!this.batch.length) {
      return;
    }

    const csv = stringify(this.batch, {
      delimiter: this.delimiter,
      record_delimiter: '\n',
      quoted_empty: true,
      quoted_match: /\r/,
    });

    this.chunks.push(Buffer.from(csv));
    this.batch.length = 0;
    this.batchSize = 0;
  }
}
