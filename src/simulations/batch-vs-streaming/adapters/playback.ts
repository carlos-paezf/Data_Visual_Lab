import type { PlaybackCapabilities, PlaybackController, PlaybackSnapshot } from '../../../shared/playback/contracts';
import { chapterById } from '../chapters';
import { secs } from '../components/format';
import { segmentOf, SPEEDS, usePlayer, type PlayerState } from '../stores/player';

/**
 * Adaptador de dominio: expone la reproducción de Batch vs. Stream (reloj simulado en milisegundos sobre
 * una traza de operaciones) con el contrato compartido. El almacén sigue siendo la única fuente de verdad;
 * aquí solo se traduce. La posición lógica es el tiempo simulado.
 */
const capabilities: PlaybackCapabilities = { autoplay: true, step: true, stepBack: true, seek: true, restart: true, speeds: SPEEDS };

type Deps = Pick<PlayerState, 'playing' | 'simTime' | 'cursor' | 'trace' | 'chapterId' | 'speed' | 'playWall'>;
const KEYS: (keyof Deps)[] = ['playing', 'simTime', 'cursor', 'trace', 'chapterId', 'speed', 'playWall'];
let cache: { deps: Deps; snapshot: PlaybackSnapshot } | null = null;

function getSnapshot(): PlaybackSnapshot {
  const s = usePlayer.getState();
  if (cache && KEYS.every((k) => cache?.deps[k] === s[k])) return cache.snapshot;
  const ch = chapterById(s.chapterId);
  // El capítulo de casos es una discusión: no hay nada que reproducir.
  const idle = ch.view === 'cases';
  const ended = s.simTime >= segmentOf(ch, s.trace)[1];
  const end = s.trace.endTime;
  const snapshot: PlaybackSnapshot = {
    status: idle ? 'idle' : s.playing ? 'playing' : ended ? 'ended' : 'paused',
    position: s.simTime, min: 0, max: end, seekStep: 10,
    progress: end ? s.simTime / end : 0,
    positionLabel: secs(s.simTime, 2), rangeLabel: secs(end, 0),
    speed: s.speed, elapsedMs: s.playWall, simulatedMs: s.simTime,
    canPlay: !idle,
    canStepForward: !idle && s.cursor < s.trace.ops.length - 1,
    canStepBack: !idle && s.cursor >= 0,
    canSeek: !idle,
    canRestart: !idle,
  };
  cache = { deps: { playing: s.playing, simTime: s.simTime, cursor: s.cursor, trace: s.trace, chapterId: s.chapterId, speed: s.speed, playWall: s.playWall }, snapshot };
  return snapshot;
}

export const bvsPlayback: PlaybackController = {
  capabilities,
  getSnapshot,
  subscribe: (listener) => usePlayer.subscribe(listener),
  play: () => usePlayer.getState().play(),
  pause: () => usePlayer.getState().pause(),
  toggle: () => usePlayer.getState().toggle(),
  step: (direction) => usePlayer.getState().step(direction),
  seek: (position) => usePlayer.getState().seekTime(position),
  restart: () => usePlayer.getState().restart(),
  setSpeed: (speed) => { if (SPEEDS.includes(speed as (typeof SPEEDS)[number])) usePlayer.getState().set({ speed }); },
  tick: (dtMs, wallMs) => usePlayer.getState().tick(dtMs, wallMs),
};
