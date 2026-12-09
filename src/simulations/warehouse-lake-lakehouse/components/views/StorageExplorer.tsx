import type { FileDecision } from '../../domain';
import { fmtInt } from '../../content/format';
import { storageObjects, type StorageObject } from '../../state/models-d';
import { asText, filesOf } from '../../state/runs';
import type { WllView } from '../../state/view';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

/**
 * Umbral por defecto (bytes SIMULADOS) bajo el cual un archivo de datos se marca «archivo pequeño». Es un parámetro de la vista: los
 * capítulos 5 y 7 reutilizan `StorageTree` con el suyo.
 */
export const DEFAULT_SMALL_FILE_BYTES = 70;

/** Estado de un objeto en texto (el estado nunca depende solo del color: lleva glifo y palabra). */
export const STATUS_TEXT: Readonly<Record<string, string>> = {
  listed: '● listado en la carpeta', registered: '● registrado en el catálogo', unregistered: '◌ fuera del catálogo', active: '● activo (versión vigente)',
  retained: '◐ retenido (versión anterior)', obsolete: '◌ obsoleto (pendiente de eliminar)', orphan: '✕ huérfano (ninguna versión lo referencia)',
  candidate: '◌ candidato (escrito, aún no publicado)', external: '◆ bruto en aterrizaje (fuera de la tabla)',
};
const statusText = (s: string): string => STATUS_TEXT[s] ?? s;

const STRUCTURE_TEXT: Readonly<Record<string, string>> = { estructurado: 'estructurado', semiestructurado: 'semiestructurado', 'no estructurado': 'no estructurado' };
const FORMAT_TEXT: Readonly<Record<string, string>> = { csv: 'CSV', json: 'JSON', avro: 'Avro', parquet: 'Parquet', segment: 'segmento gestionado', opaque: 'objeto opaco' };
const KIND_TEXT: Readonly<Record<string, string>> = { document: 'documento', image: 'imagen' };
const formatOf = (o: StorageObject): string => (o.format === 'opaque' ? `${FORMAT_TEXT.opaque} (${KIND_TEXT[o.kind] ?? o.kind})` : FORMAT_TEXT[o.format] ?? o.format);
const OPAQUE_NOTE = 'objeto opaco: el motor de consulta no lo lee';

/** Decisión de la última consulta terminada sobre un objeto (de `ExecTrace.files`), en texto con glifo. */
export function decisionText(o: StorageObject, d: FileDecision | undefined, finished: boolean): string {
  if (!o.tabular) return `– ${OPAQUE_NOTE}`;
  if (o.status === 'external') return '– fuera del alcance de las consultas (zona de aterrizaje)';
  if (!finished) return '– sin consulta terminada';
  if (!d) return '– no considerado por la consulta';
  if (d.decision === 'read') return '◉ abierto y leído';
  if (d.mechanism === 'partition') return '✕ descartado por partición, sin abrirlo';
  if (d.mechanism === 'stats') return d.opened ? '✕ descartado por estadísticas, tras abrirlo' : '✕ descartado por estadísticas, sin abrirlo';
  return '✕ descartado';
}

interface Group {
  readonly folder: string;
  readonly objects: readonly StorageObject[];
  readonly files: number;
  readonly rows: number;
  readonly bytes: number;
  readonly small: number;
  readonly byStatus: readonly (readonly [string, number])[];
}

/** Agrupa por carpeta (que incluye la partición cuando la ruta la lleva) con los totales de archivos, filas y bytes SIMULADOS. */
export function groupsOf(objects: readonly StorageObject[], smallFileBytes: number): readonly Group[] {
  const by = new Map<string, StorageObject[]>();
  for (const o of objects) by.set(o.folder, [...(by.get(o.folder) ?? []), o]);
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([folder, list]) => {
    const status = new Map<string, number>();
    for (const o of list) status.set(o.status, (status.get(o.status) ?? 0) + 1);
    return {
      folder, objects: list, files: list.length, rows: list.reduce((a, o) => a + o.rows, 0), bytes: list.reduce((a, o) => a + o.bytes, 0),
      small: list.filter((o) => isSmall(o, smallFileBytes)).length, byStatus: [...status.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    };
  });
}

const isSmall = (o: StorageObject, limit: number): boolean => o.tabular && o.role === 'data' && o.status !== 'external' && o.bytes < limit;
const slug = (s: string): string => s.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
const partitionText = (p: Readonly<Record<string, string>> | null): string => (p ? Object.entries(p).map(([k, v]) => `${k}=${v}`).join(', ') : '');

export interface StorageTreeProps {
  readonly objects: readonly StorageObject[];
  readonly activePath: string | null;
  readonly smallFileBytes?: number;
  readonly decisions?: ReadonlyMap<string, FileDecision> | null;
  readonly finished?: boolean;
  readonly hidden?: ReadonlySet<string>;
}

/** Árbol por carpeta/partición: totales por grupo (archivos, filas y bytes SIMULADOS) y marca de archivo pequeño. Lo reutilizan los capítulos 5 y 7. */
export function StorageTree({ objects, activePath, smallFileBytes = DEFAULT_SMALL_FILE_BYTES, decisions = null, finished = false, hidden = new Set() }: StorageTreeProps) {
  if (hidden.has('storage:tree')) return <section aria-label="Árbol de carpetas" data-testid="storage-tree"><h4>Árbol de carpetas</h4><Masked /></section>;
  const groups = groupsOf(objects, smallFileBytes);
  return (
    <section className="wll-storage-tree" aria-label="Árbol de carpetas" data-testid="storage-tree">
      <h4>Árbol de carpetas <small className="muted">totales por carpeta · bytes SIMULADOS · «archivo pequeño» = menos de {fmtInt(smallFileBytes)} bytes SIMULADOS</small></h4>
      <ul className="wll-tree">
        {groups.map((g) => (
          <li key={g.folder} data-testid={`group-${slug(g.folder)}`} data-files={g.files} data-rows={g.rows} data-bytes={g.bytes}>
            <p className="g-head"><b>{g.folder || '(raíz)'}/</b> <span className="g-tot">{fmtInt(g.files)} {g.files === 1 ? 'objeto' : 'objetos'} · {fmtInt(g.rows)} filas · {fmtInt(g.bytes)} bytes SIMULADOS</span>
              {g.small > 0 && <span className="status-chip" data-small={g.small}>▫ {g.small} {g.small === 1 ? 'archivo pequeño' : 'archivos pequeños'}</span>}</p>
            <p className="muted g-status">{g.byStatus.map(([s, n]) => `${n} ${statusText(s).replace(/^[^\p{L}]+/u, '')}`).join(' · ')}</p>
            <ul>
              {g.objects.map((o) => {
                const active = o.path === activePath;
                const d = decisions?.get(o.path);
                return (
                  <li key={o.path} data-testid={`leaf-${slug(o.name)}`} data-active={active || undefined} data-small={isSmall(o, smallFileBytes) || undefined}>
                    {active && <b className="wll-active-mark">▶ paso activo </b>}<span className="mono">{o.name}</span>{' '}
                    <small className="muted">{formatOf(o)}{partitionText(o.partition) ? ` · ${partitionText(o.partition)}` : ''}{!o.tabular && hidden.has('storage:decisions') ? ` · ${OPAQUE_NOTE}` : ''}</small>
                    {isSmall(o, smallFileBytes) && <span className="status-chip" data-testid="small-mark"> ▫ archivo pequeño</span>}
                    {hidden.has('storage:decisions') ? null : <small className="muted"> · {decisionText(o, d, finished)}</small>}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ObjectsTable({ objects, activePath, decisions, finished, hidden, smallFileBytes }: Required<Pick<StorageTreeProps, 'objects' | 'finished' | 'hidden'>> & Pick<StorageTreeProps, 'activePath' | 'decisions' | 'smallFileBytes'>) {
  if (hidden.has('storage:objects')) return <section aria-label="Objetos del almacén" data-testid="storage-objects"><h4>Objetos del almacén</h4><Masked /></section>;
  const masked = hidden.has('storage:decisions');
  const limit = smallFileBytes ?? DEFAULT_SMALL_FILE_BYTES;
  return (
    <section aria-label="Objetos del almacén" data-testid="storage-objects">
      <h4>Objetos del almacén <small className="muted">bytes SIMULADOS</small></h4>
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Tabla de objetos del almacén">
        <table className="wll-table">
          <thead><tr><th scope="col">Ruta</th><th scope="col">Estructura</th><th scope="col">Formato</th><th scope="col">¿Tabular?</th><th scope="col">Filas</th><th scope="col">Bytes SIMULADOS</th><th scope="col">Estado</th><th scope="col">Última consulta</th></tr></thead>
          <tbody>
            {objects.map((o) => {
              const active = o.path === activePath;
              return (
                <tr key={o.path} data-testid={`obj-${slug(o.name)}`} data-active={active || undefined} data-tabular={o.tabular} data-structure={o.structure}>
                  <th scope="row"><span className="mono">{o.path}</span>{active && <b className="wll-active-mark"> ▶ paso activo</b>}</th>
                  <td>{STRUCTURE_TEXT[o.structure] ?? o.structure}</td>
                  <td>{formatOf(o)}</td>
                  <td>{o.tabular ? 'sí' : `no · ${OPAQUE_NOTE}`}</td>
                  <td className="num">{o.tabular ? fmtInt(o.rows) : '—'}</td>
                  <td className="num">{fmtInt(o.bytes)}{isSmall(o, limit) ? ' ▫ archivo pequeño' : ''}</td>
                  <td>{statusText(o.status)}</td>
                  <td>{masked ? <Masked /> : decisionText(o, decisions?.get(o.path), finished)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface TableSummary { readonly table: string; readonly segments: number; readonly activeSegments: number; readonly rows: number; readonly bytes: number }

/** Warehouse: los segmentos los administra el motor; solo se muestra el total por tabla, nunca una ruta de archivo. */
function summaryOf(segments: readonly StorageObject[]): readonly TableSummary[] {
  const by = new Map<string, StorageObject[]>();
  for (const o of segments) by.set(o.table ?? o.folder, [...(by.get(o.table ?? o.folder) ?? []), o]);
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([table, list]) => ({
    table, segments: list.length, activeSegments: list.filter((o) => o.status === 'active').length,
    rows: list.filter((o) => o.status === 'active').reduce((a, o) => a + o.rows, 0), bytes: list.reduce((a, o) => a + o.bytes, 0),
  }));
}

function ManagedTables({ segments, activeTable, hidden }: { segments: readonly StorageObject[]; activeTable: string | null; hidden: ReadonlySet<string> }) {
  const tables = summaryOf(segments);
  return (
    <section aria-label="Tablas gestionadas por el motor" data-testid="storage-tables">
      <h4>Tablas gestionadas por el motor <small className="muted">bytes SIMULADOS</small></h4>
      <p data-testid="segments-notice" className="wll-notice">Los segmentos los administra el motor y NO se exponen como archivos: quien consulta ve tablas, no rutas. Aquí solo se muestra el total por tabla.</p>
      {hidden.has('storage:objects') ? <Masked /> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Tabla de tablas gestionadas">
          <table className="wll-table">
            <thead><tr><th scope="col">Tabla</th><th scope="col">Segmentos activos</th><th scope="col">Filas vigentes</th><th scope="col">Bytes SIMULADOS (todos los segmentos)</th><th scope="col">Estructura</th></tr></thead>
            <tbody>
              {tables.map((t) => (
                <tr key={t.table} data-testid={`table-${slug(t.table)}`} data-active={t.table === activeTable || undefined} data-rows={t.rows} data-bytes={t.bytes}>
                  <th scope="row">{t.table}{t.table === activeTable && <b className="wll-active-mark"> ▶ paso activo</b>}</th>
                  <td className="num">{fmtInt(t.activeSegments)} de {fmtInt(t.segments)}</td><td className="num">{fmtInt(t.rows)}</td><td className="num">{fmtInt(t.bytes)}</td><td>estructurado · segmento administrado</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Ruta u objeto que el paso activo toca (su entrada o su salida), si lo hay. */
export function activeTarget(view: WllView): { readonly path: string | null; readonly table: string | null } {
  const step = view.focus.step;
  if (!step) return { path: null, table: null };
  const path = asText(step.output['path']) || asText(step.input['path']);
  const table = asText(step.input['table']) || asText(step.output['table']);
  return { path: path || null, table: table || null };
}

/** Capítulos 2 a 5: el almacén tal como lo ve el motor, con lo que la última consulta terminada hizo con cada archivo. */
export function StorageExplorer({ view, hidden }: StageViewProps) {
  const all = storageObjects(view.focus.state, { includeRaw: true });
  const segments = all.filter((o) => o.format === 'segment');
  const exposed = all.filter((o) => o.format !== 'segment');
  const q = view.focus.query;
  const finished = q !== null && q.complete;
  const decisions = finished && q ? new Map(filesOf(q.query).map((d) => [d.path, d])) : null;
  const target = activeTarget(view);
  return (
    <section className="wll-storage" aria-label="Explorador de almacenamiento" data-testid="storage-explorer">
      <p className="muted wll-storage-intro">Bytes y tiempos SIMULADOS con los anchos declarados de la especificación; los objetos opacos son sintéticos.</p>
      {all.length === 0 && <p className="muted" data-testid="storage-empty">Todavía no hay objetos en el almacén: avance la reproducción.</p>}
      {segments.length > 0 && <ManagedTables segments={segments} activeTable={target.table} hidden={hidden} />}
      {exposed.length > 0 && (
        <>
          <StorageTree objects={exposed} activePath={target.path} decisions={decisions} finished={finished} hidden={hidden} />
          <ObjectsTable objects={exposed} activePath={target.path} decisions={decisions} finished={finished} hidden={hidden} />
        </>
      )}
    </section>
  );
}
