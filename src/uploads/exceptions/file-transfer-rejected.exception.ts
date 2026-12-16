export class FileTransferRejected extends Error {
  constructor(
    readonly code: 'INPUT_UNAVAILABLE' | 'OUTPUT_INVALID',
    message: string,
  ) {
    super(message);
  }
}
