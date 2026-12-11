import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { DeepLinkContext, PublishedLink, type DeepLinkHost } from '../shared/links/deepLink';
import { CATALOG, findModule } from './catalog';
import type { CatalogEntry } from './contracts';
import { Library } from './Library';
import { LoadBoundary, tagLoadErrors } from './LoadBoundary';
import { absoluteHref, LIBRARY_HREF, replaceHash, useNavigation } from './router';

/** Aviso de un enlace aplicado solo en parte: qué parámetros se ignoraron y por qué. */
function LinkNotice({ reasons, onClose }: { reasons: readonly string[]; onClose: () => void }) {
  return (
    <div className="shell-link-notice" role="status" data-testid="link-notice">
      <p><b>El enlace se abrió solo en parte:</b> {reasons.join('; ')}.</p>
      <p>
        <a className="btn small" href={LIBRARY_HREF}>Volver a la biblioteca</a>{' '}
        <button type="button" className="btn small" onClick={onClose} data-testid="link-notice-close">Cerrar aviso</button>
      </p>
    </div>
  );
}

/** Application Shell: decide qué se muestra (biblioteca o un módulo) y entrega al módulo la petición de la URL. */
export function Shell({ catalog = CATALOG }: { catalog?: readonly CatalogEntry[] }) {
  const { route, seq } = useNavigation();
  const module = route.name === 'simulation' ? findModule(catalog, route.id) : undefined;
  // El componente diferido se crea una vez por módulo. Al volver a la biblioteca el módulo se desmonta;
  // si conserva su estado es porque lo guarda en su propio almacén, no por este memo.
  // `attempt` fuerza una nueva petición tras un fallo de carga (React guarda la promesa rechazada de `lazy`).
  const [attempt, setAttempt] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const View = useMemo(() => (module ? lazy(tagLoadErrors(module.load)) : null), [module, attempt]);
  const [notice, setNotice] = useState<{ seq: number; reasons: string[] } | null>(null);
  // Uno por módulo montado (no por navegación): «Copiar enlace» no se desmonta ni pierde el foco al navegar.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const published = useMemo(() => new PublishedLink(), [module]);

  // Petición de la URL para el módulo montado. Se recrea solo con una navegación real (`seq`) o al cambiar de
  // módulo: el `replaceState` con que el módulo refleja su estado no la altera, así que no hay bucle.
  const host = useMemo<DeepLinkHost | null>(() => {
    if (!module || route.name !== 'simulation') return null;
    const parserRejected = route.rejected.map((r) => `el parámetro «${r.key}» ${r.reason}`);
    return {
      request: { simulationId: module.meta.id, params: route.params, seq },
      onApplied: (s, rejected) => {
        const reasons = [...parserRejected, ...rejected];
        setNotice(reasons.length ? { seq: s, reasons } : null);
      },
      replaceHash,
      absoluteHref: (fragment) => absoluteHref(fragment),
      published,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, seq]);

  useEffect(() => {
    document.title = module ? `${module.meta.title} — Data Visual Lab` : 'Data Visual Lab — Biblioteca de simulaciones';
  }, [module]);

  useEffect(() => { if (!module) setNotice(null); }, [module]);

  if (!module || !View || !host) {
    return (
      <Library catalog={catalog}
        missing={route.name === 'simulation' ? route.id : null}
        invalid={route.name === 'invalid' ? route.hash : null} />
    );
  }
  return (
    <DeepLinkContext.Provider value={host}>
      <LoadBoundary key={`${module.meta.id}-${attempt}`} onRetry={() => setAttempt((n) => n + 1)}>
        <Suspense fallback={<p className="shell-loading" role="status">Cargando la simulación…</p>}>
          <View libraryHref={LIBRARY_HREF} meta={module.meta} />
        </Suspense>
      </LoadBoundary>
      {notice && notice.seq === seq && <LinkNotice reasons={notice.reasons} onClose={() => setNotice(null)} />}
    </DeepLinkContext.Provider>
  );
}
