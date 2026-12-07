import type { JoinOutcome } from '../domain/joins';
import type { LabRun } from '../domain/pushdownLab';
import type { RunResult } from '../domain/types';
import { aggregateRows, capabilityRows, delegableOf, physicalSummary, reductionPct, type CapabilityRow, type TransferRow } from '../state/explore';
import { fmt, plural } from './format';

/**
 * Textos de conclusión de los exploradores de los capítulos 2 y 5 a 8. Se calculan con cifras del dominio y son los que
 * el candado de evaluación oculta (claves `text:*`): los componentes y las pruebas usan estas mismas funciones.
 */

const names = (rows: readonly CapabilityRow[]): string => (rows.length ? rows.map((r) => r.name).join(', ') : 'ninguna');

/** Capítulo 2: qué puede delegar cada conector. */
export function delegableNote(): string {
  const rows = capabilityRows();
  const only = (f: (r: CapabilityRow) => boolean) => names(rows.filter(f));
  const eq = rows.filter((r) => r.predicate && r.ops.length === 1);
  return `Aceptan filtro: ${only((r) => r.predicate)}${eq.length ? ` (${names(eq)} solo con «${eq[0].ops[0]}»)` : ''}. Proyección: ${only((r) => r.projection)}. Agregación: ${only((r) => r.aggregation)}. Join en origen: ${only((r) => r.join)}. `
    + `Lo que un conector no declara se hace en el motor federado, después de transferir los datos.`;
}

export const delegableLines = (): string[] => capabilityRows().map((r) => `${r.name}: ${delegableOf(r).join(', ') || 'nada'}`);

/** Capítulo 5: cómo se reparte el plan físico entre fuentes y motor. */
export function physicalNote(run: RunResult): string {
  const s = physicalSummary(run);
  return `El plan físico tiene ${s.total} operadores: ${s.atSource} corren en las fuentes (${s.pushed} delegados), ${s.atEngine} en el motor federado y ${s.network} son transferencias por la red. `
    + `El plan lógico es el mismo con o sin delegación; solo cambia dónde corre cada operador.`;
}

/** Capítulo 6: efecto del filtro delegado en las filas y los bytes. */
export function predicateNote(rows: readonly TransferRow[], lab: LabRun): string {
  const facts = rows.filter((r) => r.pushed.length > 0 || r.plainRows !== r.rows);
  const plainRows = rows.reduce((a, r) => a + r.plainRows, 0);
  const nowRows = rows.reduce((a, r) => a + r.rows, 0);
  const plainBytes = rows.reduce((a, r) => a + r.plainBytes, 0);
  const nowBytes = rows.reduce((a, r) => a + r.bytes, 0);
  return `${facts.length ? `Con el filtro delegado cruzan ${plural(nowRows, 'fila', 'filas')} y ${fmt(nowBytes)} B en lugar de ${plural(plainRows, 'fila', 'filas')} y ${fmt(plainBytes)} B (${Math.abs(reductionPct(plainBytes, nowBytes))} % ${nowBytes <= plainBytes ? 'menos' : 'más'}).` : 'En esta variante no se delega ningún filtro: todas las filas cruzan la red.'} `
    + `En el laboratorio (${lab.accepted.selectivityPct} % de selectividad) delegar deja ${plural(lab.variants[1].transferred, 'fila', 'filas')} de ${fmt(lab.accepted.records)}. ${lab.insight}`;
}

/** Capítulo 7: qué agregados se delegan y por qué. */
export function aggregationNote(): string {
  const rows = aggregateRows();
  const yes = rows.filter((r) => r.delegated).map((r) => r.fn.toUpperCase());
  const no = rows.filter((r) => !r.delegated).map((r) => r.fn.toUpperCase());
  return `Se delegan como parciales: ${yes.join(', ')} (AVG se calcula como SUM/COUNT de los parciales). No se delegan: ${no.join(', ')}, porque sumar parciales contaría dos veces. `
    + `Además, un conector que no agrega (como el ERP) recibe la agregación parcial en el motor federado.`;
}

/** Capítulo 8: lectura del join elegido. */
export function joinsNote(o: JoinOutcome): string {
  const s = o.stats;
  const card = s.cardinality === 'none' ? 'sin claves en común' : `cardinalidad ${s.cardinality}`;
  return `Estrategia aplicada: «${o.used}». `
    + `El join corre en ${o.joinSystem} y entrega ${plural(s.resultRows, 'fila', 'filas')} de ${plural(s.leftRows, 'fila izquierda', 'filas izquierdas')} (${card}; factor de multiplicación ${String(Math.round(s.fanOut * 100) / 100).replace('.', ',')}). `
    + `${s.nullKeysLeft + s.nullKeysRight > 0 ? 'Las claves nulas no emparejan nunca. ' : ''}${s.duplicateKeysRight > 0 ? 'Hay claves repetidas en la derecha: el join multiplica sus filas. ' : ''}${o.notes.join(' ')}`;
}
