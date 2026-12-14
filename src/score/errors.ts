/** Thrown when a score file cannot be read. The message is meant for the user. */
export class ScoreParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScoreParseError';
  }
}
