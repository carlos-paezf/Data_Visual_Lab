import { useRef, type ReactNode } from 'react';
import { useBox } from './hooks';

/** Ancho aproximado de un carácter monoespaciado respecto del tamaño de fuente. */
export const MONO_EM = 0.6;

/** Une las partes que caben en `maxChars`, descartando las últimas (las menos prioritarias). */
export function fitParts(parts: (string | false | null | undefined)[], maxChars: number, sep = ' · '): string {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    const next = out ? out + sep + p : p;
    if (next.length > maxChars) break;
    out = next;
  }
  return out;
}

/**
 * Lienzo SVG adaptable. No escala un dibujo fijo: entrega al contenido el espacio disponible en unidades
 * de usuario (`vw` × `vh`) para que calcule su geometría, y fija cuántos píxeles mide cada unidad (`k`).
 *
 * - Si sobra espacio, `k` crece: el dibujo llena el contenedor.
 * - `k` nunca baja de `floor`: el texto conserva su tamaño mínimo. Si el contenido mínimo (`minW` × `minH`)
 *   no cabe, el lienzo se desplaza dentro de su contenedor en lugar de encogerse.
 */
export function FitSvg({ minW, minH, textScale = 1, className, label, describedBy, children }: {
  minW: number; minH: number; textScale?: number; className: string; label: string; describedBy?: string;
  children: (vw: number, vh: number) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(ref);
  const W = box.w || minW;
  const H = box.h || minH;
  // Una unidad del lienzo nunca mide menos de 1 px, en ninguna resolución: si no cabe, el lienzo se desplaza (FE2-02).
  const floor = textScale;
  const k = Math.max(Math.min(W / minW, H / minH), floor);
  const overX = minW * k > W + 1;
  const overY = minH * k > H + 1;
  const bar = 14;
  const pxW = overX ? Math.ceil(minW * k) : W - (overY ? bar : 0);
  const pxH = overY ? Math.ceil(minH * k) : H - (overX ? bar : 0);
  const scroll = overX || overY;
  return (
    <div ref={ref} className={`fit-svg ${scroll ? 'scroll' : ''}`} data-k={k.toFixed(3)}
      {...(scroll ? { tabIndex: 0, role: 'group', 'aria-label': `${label} (desplazable)` } : {})}>
      <svg className={className} width={pxW} height={pxH} viewBox={`0 0 ${pxW / k} ${pxH / k}`} role="group"
        aria-label={label} aria-describedby={describedBy}>
        {children(pxW / k, pxH / k)}
      </svg>
    </div>
  );
}
