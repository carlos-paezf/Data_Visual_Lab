import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { DisplayPrefs } from '../controls/DisplayControls';
import type { Mode } from '../modes/modes';
import type { PlaybackController } from '../playback/contracts';
import { usePlaybackLoop } from '../playback/usePlayback';
import { COMPACT_QUERY, DRAWER_OVER_QUERY, useMedia, useViewportScale } from '../ui/hooks';
import { Splitter } from '../ui/Splitter';
import '../ui/sim-shell.css';
import './shell-panels.css';
import { useOverlayPolicy, type ShellPanel, type ShellPanelState } from './useOverlayPolicy';
import { useShortcuts, type ShellShortcuts } from './useShortcuts';

export interface ShellSizes {
  /** Tamaños elegidos por el usuario (px); null = tamaño por defecto. */
  sideW: number | null;
  metricsH: number | null;
  onChange: (patch: { sideW?: number | null; metricsH?: number | null }) => void;
}

export interface SimulationShellProps {
  /** Identidad del módulo: el término técnico titula la simulación para las ayudas técnicas. */
  identity: { id: string; term: string };
  /** Clases de la raíz propias del módulo (su clase raíz de estilos y sus estados). */
  rootClass?: string;
  /** Variables CSS propias del módulo. */
  style?: CSSProperties;
  mode: Mode;
  display: DisplayPrefs;
  /** Reproducción del módulo; null si el módulo no reproduce nada. El armazón ejecuta su bucle y lo pausa al desmontar. */
  playback: PlaybackController | null;
  shortcuts?: ShellShortcuts;
  /** Paneles que el usuario tiene abiertos y cómo cambiarlos (los usa la política de superposición). */
  panels: ShellPanelState;
  onPanels: (patch: Partial<Record<ShellPanel, boolean>>) => void;
  sizes?: ShellSizes;

  /** Regiones. Cada una es contenido del módulo; una región sin contenido no se dibuja. */
  header: ReactNode;
  controls: ReactNode;
  /** Visualización principal. */
  stage: ReactNode;
  /** Valor de `data-view` del escenario (lo usan los estilos del módulo). */
  stageView?: string;
  stageColClass?: string;
  /** Franja de explicación bajo el escenario; se muestra cuando no hay panel lateral acoplado. */
  caption?: ReactNode;
  metrics?: ReactNode;
  /** Panel lateral: código, inspector, explicación o lo que el módulo necesite. */
  side?: ReactNode;
  sideLabel?: string;
  /** Panel del docente o de configuración. */
  drawer?: ReactNode;
  /** Región de estado para lectores de pantalla. */
  announcer?: ReactNode;
}

/**
 * Armazón de simulador: compone la experiencia común (cabecera, escenario, paneles, barra de controles),
 * la maquetación adaptable, el bucle de reproducción, los atajos de teclado y la política de paneles.
 * No conoce ningún dominio: todo el contenido llega por composición y la reproducción por contrato.
 */
export function SimulationShell(props: SimulationShellProps) {
  const { identity, mode, display, playback, panels, sizes } = props;
  usePlaybackLoop(playback);
  useShortcuts(playback, props.shortcuts);
  const compact = useMedia(COMPACT_QUERY);
  const drawerOver = useMedia(DRAWER_OVER_QUERY);
  useOverlayPolicy(compact, panels, props.onPanels);
  const vp = useViewportScale();
  // Montaje completo (efectos incluidos): lo usan las pruebas para no actuar a mitad del arranque.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const presentation = mode === 'presentation';
  const side = props.side ?? null;
  const metrics = props.metrics ?? null;
  const drawer = presentation ? null : props.drawer ?? null;
  const classes = [
    'app', props.rootClass, `mode-${mode}`, compact ? 'compact' : 'roomy', drawerOver && !compact ? 'drawer-over' : '',
    presentation ? 'presentation' : '', display.reducedMotion ? 'reduced' : '',
    // Animación pedida explícitamente: anula la regla global de prefers-reduced-motion de tokens.css.
    !display.reducedMotion && display.motion === 'full' ? 'motion-full' : '', drawer ? 'with-drawer' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={classes} data-mode={mode} data-module={identity.id} data-ready={ready}
      style={{
        ['--scale' as string]: (presentation ? display.fontScale * 1.08 : display.fontScale) * vp,
        ...(sizes?.sideW ? { ['--side-w' as string]: `${sizes.sideW}px` } : {}),
        ...(sizes?.metricsH ? { ['--metrics-h' as string]: `${sizes.metricsH}px` } : {}),
        ...props.style,
      }}>
      <h1 className="sr-only">Simulación: {identity.term}</h1>
      {props.announcer}
      {props.header}
      <main className={`main ${side ? '' : 'no-side'}`}>
        {drawer}
        <div className={`stage-col ${metrics ? 'with-metrics' : ''} ${props.stageColClass ?? ''}`}>
          <div className="stage" data-view={props.stageView}>{props.stage}</div>
          {(!side || compact) && props.caption}
          {metrics && !compact && sizes && (
            <Splitter orientation="horizontal" invert label="Alto del panel de métricas" testId="split-metrics"
              value={sizes.metricsH ?? Math.round(352 * display.fontScale * vp)} min={200} max={Math.round(window.innerHeight * 0.6)}
              onChange={(px) => sizes.onChange({ metricsH: px })} onReset={() => sizes.onChange({ metricsH: null })} />
          )}
          {metrics}
        </div>
        {side && !compact && sizes && (
          <Splitter orientation="vertical" invert label="Ancho del panel lateral" testId="split-side"
            value={sizes.sideW ?? Math.round(Math.min(640, Math.max(440, window.innerWidth * 0.32)))} min={340} max={Math.round(window.innerWidth * 0.55)}
            onChange={(px) => sizes.onChange({ sideW: px })} onReset={() => sizes.onChange({ sideW: null })} />
        )}
        {side && (
          <div className="side-col" role="region" aria-label={props.sideLabel ?? 'Panel lateral'} tabIndex={-1}>{side}</div>
        )}
      </main>
      {props.controls}
    </div>
  );
}
