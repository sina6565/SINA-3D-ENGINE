/** Reconstructed contract baseline. Expected failures are represented as values. */
import type { SinaError } from "./errors.js";

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: SinaError };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const err = <T = never>(error: SinaError): Result<T> => ({ ok: false, error });

export function unwrap<T>(result: Result<T>): T {
  if (result.ok) return result.value;
  throw result.error;
}
