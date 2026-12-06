import { useMemo } from 'react';
import { chapterById } from '../../chapters';
import type { Arch } from '../../engine/types';
import { readOutcome } from '../../outcome';
import { usePlayer } from '../../stores/player';
import { secs } from '../format';

/**
 * Lectura del resultado: condiciones declaradas del escenario y hallazgos calculados por el motor
 * en el instante actual. No contiene conclusiones escritas a mano ni generalizaciones.
 */
export function Reading() {
  const sim = usePlayer((s) => s.sim);
  const simTime = usePlayer((s) => s.simTime);
  const trace = usePlayer((s) => s.trace);
  const chapterId = usePlayer((s) => s.chapterId);
  const variantId = usePlayer((s) => s.variantId);
  const overrides = usePlayer((s) => s.overrides.length);
  const injected = usePlayer((s) => s.injected.length);
  const ch = chapterById(chapterId);
  const variant = ch.variants?.find((v) => v.id === variantId);
  const archs = useMemo<Arch[]>(() => (trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream']), [trace]);
  const reading = useMemo(() => readOutcome(sim, trace, archs, simTime), [sim, trace, archs, simTime]);

  return (
    <section className="reading" aria-label="Lectura del resultado" data-testid="reading">
      <p className="reading-scope">
        Lectura en t = {secs(sim.now, 2)}. Vale solo para esta configuración y esta entrada: otra carga, otro costo por registro
        u otro intervalo pueden invertir el resultado.
      </p>
      {variant?.diff && (
        <>
          <h3>Qué cambia en esta variante</h3>
          <p>{variant.diff}</p>
        </>
      )}
      {(overrides > 0 || injected > 0) && (
        <p className="reading-warn">
          ⚠ Escenario modificado: {overrides > 0 && `${overrides} parámetro(s) cambiado(s)`}{overrides > 0 && injected > 0 && ' y '}
          {injected > 0 && `${injected} incidente(s) inyectado(s)`}. Las condiciones siguientes ya lo reflejan.
        </p>
      )}
      <h3>Condiciones de cada arquitectura</h3>
      <ul>{reading.config.map((line) => <li key={line}>{line}</li>)}</ul>
      <h3>Qué muestra el motor hasta ahora</h3>
      <ul data-testid="reading-findings">{reading.findings.map((line) => <li key={line}>{line}</li>)}</ul>
      <p className="muted">
        Todas las arquitecturas reciben la misma secuencia de eventos. Las frases anteriores se calculan con las métricas del motor;
        no son una recomendación general.
      </p>
    </section>
  );
}
