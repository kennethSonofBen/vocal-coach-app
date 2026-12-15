import { stripExtension } from './loadScoreFile.ts';

/** Thrown when scanning fails. The message is meant for the user. */
export class OmrError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OmrError';
  }
}

// DOMException is not always an Error subclass (e.g. in jsdom), so check the name only.
const isAbort = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';

/** Reads `{"error": "..."}` from a failed response, or undefined if it has none. */
async function errorFromBody(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  } catch {
    // Not JSON.
  }
  return undefined;
}

/**
 * Sends a PDF, PNG or JPEG of sheet music to the OMR service at `baseUrl` and returns the
 * recognised score as a `.mxl` file named after the original.
 */
export async function scanSheetMusic(
  file: File,
  baseUrl: string,
  signal?: AbortSignal,
): Promise<File> {
  const url = `${baseUrl.replace(/\/+$/, '')}/convert`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      body: file,
      headers: file.type ? { 'Content-Type': file.type } : undefined,
      signal,
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new OmrError('The scanning service could not be reached.');
  }
  if (response.status !== 200) {
    const message = await errorFromBody(response);
    throw new OmrError(message ?? `Scanning failed (HTTP ${response.status}).`);
  }
  const bytes = await response.arrayBuffer();
  return new File([bytes], `${stripExtension(file.name)}.mxl`);
}
