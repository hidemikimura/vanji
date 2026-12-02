/** A compile error with its location and, usually, a hint on how to fix it. */
export class CompileError extends Error {
  id: string;
  loc: { line: number; column: number };
  hint?: string;
}

export interface CompileResult {
  code: string;
  map: object | null;
  warnings: Array<{ message: string; line: number; column: number }>;
}

/**
 * Compile the html`` templates of one JavaScript module (run after TypeScript is stripped).
 * Returns null when the module has no templates. Most projects use the Vite plugin instead.
 */
export function compile(
  code: string,
  options?: { id?: string; moduleName?: string; sourceMap?: boolean }
): CompileResult | null;
