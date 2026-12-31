/** A compile error with its location and, usually, a hint on how to fix it. */
export class CompileError extends Error {
  /** Stable identifier of the kind of mistake, e.g. 'html-syntax'. See llms/diagnostics.md. */
  code: string;
  /** The message without file, position and hint. */
  reason: string;
  id: string;
  loc: { line: number; column: number };
  hint?: string;
}

/** Something that compiles but is probably wrong. `line` is 1-based, `column` 0-based. */
export interface CompileWarning {
  /** Stable identifier of the rule, e.g. 'signal-snapshot'. See llms/diagnostics.md. */
  code: string;
  message: string;
  hint: string;
  line: number;
  column: number;
}

export interface CompileResult {
  code: string;
  map: object | null;
  warnings: CompileWarning[];
}

/**
 * Compile the html`` templates of one JavaScript module (run after TypeScript is stripped).
 * Returns null when the module has no templates. Most projects use the Vite plugin instead.
 */
export function compile(
  code: string,
  options?: { id?: string; moduleName?: string; sourceMap?: boolean }
): CompileResult | null;
