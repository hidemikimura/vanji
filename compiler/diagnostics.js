// The text form shared by errors (CompileError) and warnings (the Vite plugin).
/** `[vanji] file:line:column message [code]` + a hint line: the text of every error and warning. */
export const formatDiagnostic = ({ code, message, hint }, { id, line, column }) =>
  `[vanji] ${id}:${line}:${column} ${message}${code ? ` [${code}]` : ''}${hint ? `\n  hint: ${hint}` : ''}`;
