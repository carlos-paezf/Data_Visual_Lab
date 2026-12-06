# Fase 3 (ETL vs. ELT): registro de avance

Sirve para reanudar el trabajo si se interrumpe. Commit de partida: `79b4080` (cierre de la Fase 2.2).

## Estado por incremento

| Incremento | Estado | Evidencia |
|---|---|---|
| A. Especificación y dominio | Hecho | `docs/especificaciones/etl-vs-elt.md`, `src/simulations/etl-vs-elt/domain/`, `tests/etl-domain.test.ts` (60 pruebas) |
| B. Experiencia vertical | Pendiente | — |
| C. Visualizaciones especializadas | Pendiente | — |
| D. Capítulos y laboratorio | Pendiente | — |
| E. Validación y cierre | Pendiente | — |

## Decisiones tomadas

- Motor propio por operaciones tabulares; no usa `shared/simulation` ni nada de Batch vs. Stream.
- Una secuencia global de pasos coordina las dos tuberías (`Comparison.positions`); `PlaybackController` no cambia.
- Estado por posición precalculado (`Trace.states`): retroceder y saltar son lecturas.
- Cambiar el escenario reconstruye la traza y conserva la posición acotada.

## Siguiente paso exacto

Incremento B: `content/` (capítulos, código, explicaciones), `state/store.ts`, `app/App.tsx` con `SimulationShell`,
diagrama de dos carriles y vista de operación; registrar el módulo en `platform/catalog.ts`.
