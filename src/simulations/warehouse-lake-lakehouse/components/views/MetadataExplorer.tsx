import type { Json } from '../../domain';
import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { asNum, asObject, asText } from '../../state/runs';
import { metadataModel, type ManifestEntry, type SchemaModel } from '../../state/models-d';
import type { WllView } from '../../state/view';
import { Masked } from '../bits';
import { ReadsTable } from './FileFormatExplorer';
import type { StageViewProps } from './types';

export const NO_TABLE_METADATA = 'el perfil no tiene metadatos de tabla';
export const NO_TABLE_REASON = 'Sin formato de tabla, el Lake solo guarda objetos sueltos: no hay esquema de tabla, manifiesto ni versiones. El esquema se aplica al leer y lo declara quien consulta.';

const FINDING_LABEL: Readonly<Record<string, string>> = {
  'stale-catalog': 'catálogo desactualizado', cataloged: 'catalogado y consistente', 'insufficient-metadata': 'sin entrada en el catálogo',
  'dangling-reference': 'referencia a archivos inexistentes', 'file-outside-publication': 'archivos fuera de toda publicación', 'existing-not-in-snapshot': 'archivos de otra versión',
};
const val = (v: Json | undefined): string => (v === null || v === undefined ? NOT_AVAILABLE : typeof v === 'number' ? fmtInt(v) : String(v));
const statsText = (s: ManifestEntry['stats']): string => (s === null ? 'sin estadísticas' : Object.entries(s).map(([c, x]) => `${c} ${val(x.min)}–${val(x.max)}${x.nulls ? ` (${fmtInt(x.nulls)} nulos)` : ''}`).join(' · '));

function SchemaTable({ schema, current, consumer }: { schema: SchemaModel; current: boolean; consumer: boolean }) {
  return (
    <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`Esquema ${schema.id} (tabla desplazable)`} data-testid={`meta-schema-${schema.id}`}>
      <table className="wll-table wll-schema-table">
        <caption className="wll-cap">{consumer ? 'Esquema de lectura' : 'Esquema'} {schema.id}{current ? ' · vigente' : ''}</caption>
        <colgroup><col className="col-id" /><col className="col-name" /><col className="col-type" /><col className="col-req" /></colgroup>
        <thead><tr><th scope="col" className="col-id">{consumer ? 'Posición' : 'Identificador de campo'}</th><th scope="col">Nombre</th><th scope="col">Tipo</th><th scope="col">Obligatorio</th></tr></thead>
        <tbody>{schema.fields.map((f) => (
          <tr key={f.id} data-testid={`meta-field-${schema.id}-${f.id}`}><td className="col-id">{fmtInt(f.id)}</td><th scope="row">{f.name}</th><td>{f.type}</td><td>{f.required ? 'sí' : 'no'}</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** Efecto del último cambio de esquema aplicado en la posición actual (del paso del dominio; nada recalculado). */
function evolutionOf(view: WllView) {
  const steps = view.focus.run.steps.slice(0, view.position);
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i].kind === 'schema-change') return steps[i];
  return null;
}

function Evolution({ view, hidden, schemas }: { view: WllView; hidden: ReadonlySet<string>; schemas: readonly SchemaModel[] }) {
  if (hidden.has('meta:evolution')) return <section aria-label="Cambio de esquema" data-testid="meta-evolution"><h4>Cambio de esquema</h4><Masked /></section>;
  const step = evolutionOf(view);
  if (!step) return <section aria-label="Cambio de esquema" data-testid="meta-evolution"><h4>Cambio de esquema</h4><p className="muted">Todavía no hubo un cambio de esquema en esta ejecución.</p></section>;
  const o = asObject(step.output);
  const rewritten = asNum(o['filesRewritten']);
  const cols = Array.isArray(o['filesColumns']) ? (o['filesColumns'] as readonly Json[]).map(asText) : null;
  return (
    <section aria-label="Cambio de esquema" data-testid="meta-evolution">
      <h4>Cambio de esquema</h4>
      <dl className="wll-kv">
        <div><dt>Operación</dt><dd>renombrar el campo {val(o['fieldId'])} a «{asText(o['to'])}»</dd></div>
        <div><dt>Archivos de datos reescritos</dt><dd data-testid="meta-files-rewritten" data-value={rewritten ?? undefined}>{rewritten === null ? NOT_AVAILABLE : fmtInt(rewritten)}</dd></div>
        {schemas.length > 0 ? <div><dt>Esquema vigente</dt><dd>{schemas.at(-1)!.id} ({schemas.at(-1)!.fields.map((f) => `${f.id}=${f.name}`).join(', ')})</dd></div> : null}
        {cols ? <div><dt>Columnas que declaran los archivos</dt><dd data-testid="meta-file-columns">{cols.join(', ')}</dd></div> : null}
      </dl>
    </section>
  );
}

/** Capítulo 8: metadatos de tabla y catálogo técnico; funciona con cualquier ejecución que publique el contrato de `integration/d-common.ts`. */
export function MetadataExplorer({ view, hidden }: StageViewProps) {
  const m = metadataModel(view.focus.state);
  const findings = Array.isArray(view.focus.state.metadata['catalogFindings']) ? (view.focus.state.metadata['catalogFindings'] as readonly Json[]).map(asObject) : [];
  const consumer = !m.hasTableMetadata;
  const noTable = consumer && view.focus.profile === 'lake';
  return (
    <section className="wll-meta" aria-label="Explorador de metadatos" data-testid="metadata-explorer">
      {noTable ? (
        <p className="wll-empty" role="status" data-testid="meta-no-table"><b>{NO_TABLE_METADATA[0].toUpperCase()}{NO_TABLE_METADATA.slice(1)}.</b> <span data-testid="meta-no-table-reason">{NO_TABLE_REASON}</span></p>
      ) : consumer ? (
        <p className="wll-empty" role="status" data-testid="meta-not-yet">Todavía no hay metadatos de tabla: la tabla aún no tiene ninguna versión. Avance la reproducción.</p>
      ) : null}
      {m.schemas.some((s) => s.fields.length > 0) ? (
        <section aria-label="Esquema" data-testid="meta-schema">
          <h4>{noTable ? 'Esquema de lectura (lo declara quien consulta)' : 'Esquemas por identificador de campo'}</h4>
          {hidden.has('meta:schema') ? <Masked /> : m.schemas.filter((s) => s.fields.length > 0).map((s) => <SchemaTable key={s.id} schema={s} current={s.id === m.currentSchemaId} consumer={noTable} />)}
        </section>
      ) : null}
      {m.hasTableMetadata ? (
        <>
          <section aria-label="Manifiesto" data-testid="meta-manifest">
            <h4>Manifiesto de la versión vigente{m.current !== null ? ` (versión ${m.current})` : ''}</h4>
            {hidden.has('meta:manifest') ? <Masked /> : (
              <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Manifiesto (tabla desplazable)">
                <table className="wll-table">
                  <thead><tr><th scope="col">Archivo</th><th scope="col">Añadido en</th><th scope="col">Filas</th><th scope="col">Estadísticas (mínimo–máximo)</th></tr></thead>
                  <tbody>{m.manifest.map((f) => (
                    <tr key={f.path} data-testid="meta-manifest-row"><th scope="row">{f.path}</th><td className="num">v{fmtInt(f.addedInVersion)}</td><td className="num">{fmtInt(f.rows)}</td><td>{statsText(f.stats)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
          <section aria-label="Versiones" data-testid="meta-versions">
            <h4>Versiones</h4>
            {hidden.has('meta:versions') ? <Masked /> : (
              <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Versiones (tabla desplazable)">
                <table className="wll-table">
                  <thead><tr><th scope="col">Versión</th><th scope="col">Operación</th><th scope="col">Padre</th><th scope="col">Archivos</th><th scope="col">Esquema</th></tr></thead>
                  <tbody>{m.versions.map((v) => (
                    <tr key={v.id} data-testid="meta-version-row" data-current={v.id === m.current || undefined}>
                      <th scope="row">v{fmtInt(v.id)}{v.id === m.current ? ' · vigente' : ''}</th><td>{v.operation}</td><td className="num">{v.parent === null ? '—' : `v${fmtInt(v.parent)}`}</td><td className="num">{fmtInt(v.files)}</td><td className="num">{fmtInt(v.schemaId)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
      <section aria-label="Catálogo técnico" data-testid="meta-catalog">
        <h4>Catálogo técnico</h4>
        {hidden.has('meta:catalog') ? <Masked /> : m.catalog === null ? <p className="muted" data-testid="meta-catalog-empty">Esta ejecución no tiene entrada de catálogo para la tabla.</p> : (
          <dl className="wll-kv">
            <div><dt>Tabla</dt><dd>{m.catalog.tableId}</dd></div>
            <div><dt>Ubicación</dt><dd>{m.catalog.location}</dd></div>
            <div><dt>Versión registrada</dt><dd data-testid="meta-registered-version">{m.catalog.registeredVersion === null ? NOT_AVAILABLE : fmtInt(m.catalog.registeredVersion)}</dd></div>
            <div><dt>Archivos activos registrados</dt><dd data-testid="meta-registered-files">{fmtInt(m.catalog.activeFiles.length)}</dd></div>
            <div><dt>Propietario</dt><dd data-testid="meta-owner">{m.catalog.owner ?? NOT_AVAILABLE}</dd></div>
            <div><dt>Administrador (steward)</dt><dd data-testid="meta-steward">{m.catalog.steward ?? NOT_AVAILABLE}</dd></div>
          </dl>
        )}
      </section>
      {findings.length > 0 || hidden.has('meta:findings') ? (
        <section aria-label="Inspección del catálogo" data-testid="meta-findings">
          <h4>Inspección del catálogo</h4>
          {hidden.has('meta:findings') ? <Masked /> : (
            <ul className="wll-chips">{findings.map((f, i) => (
              <li key={i} data-testid="meta-finding" data-kind={asText(f['kind'])}><b>{FINDING_LABEL[asText(f['kind'])] ?? asText(f['kind'])}</b> · {asText(f['detail'])}</li>
            ))}</ul>
          )}
        </section>
      ) : null}
      <Evolution view={view} hidden={hidden} schemas={m.schemas} />
      <ReadsTable view={view} hidden={hidden} hiddenKey="meta:reads" title="Lecturas: resultado y veredicto" testId="meta-reads" />
    </section>
  );
}
