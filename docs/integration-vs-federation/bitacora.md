# Bitácora de avance — Fase 5: Integración vs. Federación de Datos

Base: `094fa3d` (cierre de la Fase 4, árbol limpio). Sin push. Estado: **en curso**.

## Asignación de modelos (verificable en esta sesión)

- **Opus 5.5** (sesión principal): dirección técnica, especificación, dominio (motor, planificador, ejecutor,
  referencia), núcleo compartido (movimiento reducido), integración y commits.
- **Sonnet** (subagentes): gate de la Fase 4 (política de evidencia y FE-12), interfaz y contenido; verificaciones
  y revisiones independientes (agentes distintos de los implementadores).

## Gate de la Fase 4

| Punto | Estado | Evidencia |
|---|---|---|
| 2.1 Verificación independiente | Pendiente (tras 2.2–2.4) | — |
| 2.2 Política evidencia/respuesta | En curso (Sonnet) | — |
| 2.3 FE-12 Presentación | En curso (Sonnet) | — |
| 2.4 Movimiento reducido | Hecho | `f8a4a70`; `tests/motion.test.ts` (7), `e2e/motion.spec.ts` 12/12 en Chromium y WebKit |
| 2.5 Omitidas | Identificadas | Las 2 omitidas son las mismas en ambas ejecuciones: `e2e/dq.spec.ts` «capturas del capítulo 10» (1280×720 y 1920×1080), omitidas en WebKit a propósito |

## Commits

| Commit | Contenido |
|---|---|
| `f8a4a70` | Núcleo: movimiento reducido auto / sin / con animación en los 3 simuladores |
| `863325e` | Especificación y motor base (A) |
| `56c1edc` | Vigencia, caché, seguridad, linaje, incidentes y costos (Opus) |
| `48968b8` | Documentación del dominio |
| `99ddb88` | Código sincronizado, joins, laboratorio de delegación (Sonnet, verificado por Opus); benchmark del motor; linaje O(n) |

## Pruebas ejecutadas

| Fecha | Commit | Ejecución | Resultado |
|---|---|---|---|
| 2026-12-07 | `094fa3d` | Vitest completo (baseline) | 422 pasan |
| 2026-12-07 | `f8a4a70` (árbol con trabajo de Sonnet en curso) | Vitest completo | 431 pasan, 1 falla (`dq-module`: rótulo neutro del cap. 14, trabajo en curso de Sonnet) |
| 2026-12-07 | `f8a4a70` | E2E movimiento (nuevo) + 3 pruebas de movimiento existentes, Chromium y WebKit | 12 + 6 pasan |
| 2026-12-07 | `863325e` | `tests/ivf-domain.test.ts` | 19 pasan |

| 2026-12-07 | `99ddb88` | Vitest `ivf-` (5 archivos) | 114 pasan |
| 2026-12-07 | `99ddb88` | `bench/ivf.bench.ts` | 10.000 registros: federación 16,6 ms, linaje 3,3 ms (`bench-results/ivf-dominio.json`) |

## Pendientes conocidos del dominio

- El planificador no dibuja estrategias de join alternativas; `joins.ts` las modela aparte (decisión: visualizador propio).
- Falta la variante «diferencia semántica que impide delegar» (p. ej., intercalación distinta en un filtro de texto).
- El factor de carga del laboratorio afecta también al Scan (documentar).

## Siguiente paso exacto

1. Gate 2.2/2.3: esperar el informe de Sonnet (agente del gate, posiblemente bloqueado por un permiso de PowerShell),
   verificar, commitear y lanzar la verificación independiente 2.1/2.6.
2. Vertical B: en curso con Sonnet (módulo, capítulos 1, 3 y 4, E2E). Verificar y commitear al recibir el informe.
3. Después, incrementos C/D en la interfaz (capítulos 5–16, laboratorio, preguntas) y E (revisiones y regresión).
