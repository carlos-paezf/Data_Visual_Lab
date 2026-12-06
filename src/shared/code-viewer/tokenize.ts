export type Token = { t: 'kw' | 'str' | 'num' | 'com' | 'fn' | 'op' | 'id'; v: string };

/** Palabras clave por defecto: Python simplificado y pseudocódigo en español. */
export const DEFAULT_KEYWORDS: ReadonlySet<string> = new Set([
  'def', 'for', 'in', 'if', 'not', 'while', 'continue', 'return', 'True', 'False', 'None', 'is', 'pass',
  'al', 'si', 'para', 'cada', 'cuando', 'que', 'no', 'es',
]);

/** Tokenizador mínimo para resaltado de sintaxis. Comentarios con «#»; cada módulo puede dar sus palabras clave. */
export function tokenize(line: string, keywords: ReadonlySet<string> = DEFAULT_KEYWORDS): Token[] {
  const out: Token[] = [];
  const re = /(#.*$)|("[^"]*"|'[^']*')|(\b\d+(?:\.\d+)?\b)|([A-Za-zÁÉÍÓÚáéíóúñ_][\wÁÉÍÓÚáéíóúñ]*)|(\s+)|(.)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m[1]) out.push({ t: 'com', v: m[1] });
    else if (m[2]) out.push({ t: 'str', v: m[2] });
    else if (m[3]) out.push({ t: 'num', v: m[3] });
    else if (m[4]) {
      const next = line[re.lastIndex];
      out.push({ t: keywords.has(m[4]) ? 'kw' : next === '(' ? 'fn' : 'id', v: m[4] });
    } else if (m[5]) out.push({ t: 'id', v: m[5] });
    else out.push({ t: 'op', v: m[6] });
  }
  return out;
}
