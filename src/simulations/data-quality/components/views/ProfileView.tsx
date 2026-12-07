import { KIND_LABEL } from '../../content/labels';
import { num, PROFILE_METHODS } from '../../content/programs';
import { pct } from '../../domain/metrics';
import type { ColumnProfile } from '../../domain/profiling';
import { playback } from '../../state/store';
import type { ViewProps } from '../ViewArea';

/** Hallazgos por columna que una regla también mira: es la comparación «hallazgo estadístico frente a incumplimiento». */
function RuleHits({ view, column }: { view: ViewProps['view']; column: string }) {
  const hits = view.evaluation.rules.filter((r) => r.columns.includes(column) || ('column' in r.check && r.check.column === column));
  if (!hits.length) return <p className="muted" data-testid="profile-rules">Ninguna de las siete reglas mira esta columna: un hallazgo aquí no se convierte en incidencia.</p>;
  return (
    <p data-testid="profile-rules">
      Reglas que miran esta columna: {hits.map((r) => {
        const k = view.indicators.find((i) => i.ruleId === r.id)?.counts.FAIL ?? 0;
        return `${r.id} (${k} ${k === 1 ? 'incidencia' : 'incidencias'})`;
      }).join(', ')}. El perfil describe; la regla decide.
    </p>
  );
}

function Histogram({ p, locked }: { p: ColumnProfile; locked: boolean }) {
  const n = p.numeric;
  if (!n || !n.histogram.length) return null;
  const peak = Math.max(1, ...n.histogram.map((b) => b.count));
  const out = n.potentialOutliers.map((o) => o.value);
  return (
    <table className="mini hist" data-testid="profile-histogram">
      <caption>Distribución en {n.histogram.length} intervalos de igual ancho</caption>
      <thead><tr><th scope="col">Intervalo</th><th scope="col">Filas</th><th scope="col"><span className="sr-only">Proporción</span></th>{!locked && <th scope="col">Fuera de las cercas</th>}</tr></thead>
      <tbody>
        {n.histogram.map((b, i) => {
          const last = i === n.histogram.length - 1;
          const flagged = out.filter((v) => v >= b.from && (last ? v <= b.to : v < b.to));
          return (
            <tr key={`${b.from}-${i}`}>
              <th scope="row">{num(b.from)} a {num(b.to)}</th>
              <td>{b.count}</td>
              <td className="bar-cell"><span className="bar" style={{ width: `${(b.count / peak) * 100}%` }} aria-hidden="true" /></td>
              {!locked && <td>{flagged.length ? `⚑ ${flagged.map(num).join(', ')}` : ''}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Perfil de la columna en curso. El perfilamiento no aplica reglas: los atípicos se marcan, no se juzgan. */
export function ProfileView({ view, locked }: ViewProps) {
  const f = view.profile;
  if (!f) return null;
  const col = f.index === null ? null : f.profile.columns[f.index];
  return (
    <div className="profile-view" data-testid="profile-view">
      <div className="profile-cols" role="group" aria-label="Columnas de la tabla">
        {f.table.columns.map((c, i) => {
          const done = f.index !== null && i <= f.index;
          return (
            <button key={c.name} type="button" className={`${f.index === i ? 'on' : ''} ${done ? 'done' : ''}`} aria-pressed={f.index === i}
              data-testid={`profile-col-${c.name}`} onClick={() => playback.seek(i + 1)}>{c.name}</button>
          );
        })}
      </div>
      {!col ? <p className="verdict" data-testid="profile-empty">Elija una columna o avance un paso: el perfil se calcula sobre los valores de la tabla, sin aplicar reglas.</p> : (
        <>
          <h3 data-testid="profile-title">{col.name} <small className="muted">· {KIND_LABEL[col.kind]} · {f.table.columns[f.index ?? 0].label}</small></h3>
          <dl className="facts profile-facts" data-testid="profile-facts">
            <div><dt>Filas</dt><dd>{col.profile.count}</dd></div>
            <div><dt>Nulos</dt><dd data-testid="profile-nulls">{col.profile.nulls}</dd></div>
            <div><dt>Vacíos</dt><dd>{col.profile.empty}</dd></div>
            <div><dt>Distintos</dt><dd>{col.profile.distinct}</dd></div>
            <div><dt>Cardinalidad</dt><dd>{pct(col.profile.cardinality)}</dd></div>
            {col.profile.numeric && (
              <>
                <div><dt>Mínimo</dt><dd>{num(col.profile.numeric.min)}</dd></div>
                <div><dt>Q1</dt><dd data-testid="profile-q1">{num(col.profile.numeric.q1)}</dd></div>
                <div><dt>Mediana</dt><dd>{num(col.profile.numeric.median)}</dd></div>
                <div><dt>Q3</dt><dd data-testid="profile-q3">{num(col.profile.numeric.q3)}</dd></div>
                <div><dt>Máximo</dt><dd>{num(col.profile.numeric.max)}</dd></div>
                <div><dt>IQR</dt><dd data-testid="profile-iqr">{num(col.profile.numeric.iqr)}</dd></div>
                <div><dt>Cercas de Tukey</dt><dd>[{num(col.profile.numeric.fenceLow)}; {num(col.profile.numeric.fenceHigh)}]</dd></div>
                <div><dt>Media</dt><dd>{num(col.profile.numeric.mean)}</dd></div>
                <div><dt>Desv. estándar</dt><dd>{num(col.profile.numeric.sd)}</dd></div>
              </>
            )}
            {col.profile.date && (
              <>
                <div><dt>Primera fecha</dt><dd>{col.profile.date.min ?? '—'}</dd></div>
                <div><dt>Última fecha</dt><dd>{col.profile.date.max ?? '—'}</dd></div>
                <div><dt>Rango</dt><dd>{col.profile.date.spanDays ?? '—'} días</dd></div>
              </>
            )}
          </dl>
          <Histogram p={col.profile} locked={locked} />
          {col.profile.numeric && !locked && (
            <p className={col.profile.numeric.potentialOutliers.length ? 'verdict' : 'muted'} data-testid="profile-outliers">
              {col.profile.numeric.potentialOutliers.length
                ? `Potencialmente atípicos: ${col.profile.numeric.potentialOutliers.map((o) => `${num(o.value)} (fila ${o.index + 1})`).join(', ')}. Están lejos del resto, pero eso no los hace erróneos.`
                : 'Ningún valor fuera de las cercas de Tukey.'}
            </p>
          )}
          {!col.profile.numeric && col.profile.topValues.length > 0 && (
            <table className="mini" data-testid="profile-top">
              <caption>Valores más frecuentes</caption>
              <thead><tr><th scope="col">Valor</th><th scope="col">Filas</th><th scope="col">Proporción</th></tr></thead>
              <tbody>{col.profile.topValues.slice(0, 5).map((v) => <tr key={v.label}><th scope="row">{v.label || '(vacío)'}</th><td>{v.count}</td><td>{pct(v.share)}</td></tr>)}</tbody>
            </table>
          )}
          {col.profile.text && col.profile.text.topPatterns.length > 0 && (
            <table className="mini" data-testid="profile-patterns">
              <caption>Patrones de forma (letra = a, dígito = 9)</caption>
              <thead><tr><th scope="col">Patrón</th><th scope="col">Filas</th></tr></thead>
              <tbody>{col.profile.text.topPatterns.slice(0, 4).map((x) => <tr key={x.pattern}><th scope="row"><code>{x.pattern}</code></th><td>{x.count}</td></tr>)}</tbody>
            </table>
          )}
          {!locked && <RuleHits view={view} column={col.name} />}
          {!locked && <p className="muted method">{col.profile.numeric ? PROFILE_METHODS.tukeyFences : PROFILE_METHODS.patterns}</p>}
        </>
      )}
    </div>
  );
}
