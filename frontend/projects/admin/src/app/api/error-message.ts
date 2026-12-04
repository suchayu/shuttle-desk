import { HttpErrorResponse } from '@angular/common/http';

/** Turns an HTTP failure into a sentence the scorer can act on. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) {
      return 'Cannot reach the tournament server. Is the backend running on this laptop?';
    }
    const body = err.error as { error?: unknown } | null;
    if (body && typeof body.error === 'string') {
      return body.error;
    }
    return `The server returned an error (${err.status}).`;
  }
  return 'Something went wrong.';
}
