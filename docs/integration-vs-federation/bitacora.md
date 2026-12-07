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

## Pruebas ejecutadas

| Fecha | Commit | Ejecución | Resultado |
|---|---|---|---|
| 2026-12-07 | `094fa3d` | Vitest completo (baseline) | 422 pasan |
| 2026-12-07 | `f8a4a70` (árbol con trabajo de Sonnet en curso) | Vitest completo | 431 pasan, 1 falla (`dq-module`: rótulo neutro del cap. 14, trabajo en curso de Sonnet) |
| 2026-12-07 | `f8a4a70` | E2E movimiento (nuevo) + 3 pruebas de movimiento existentes, Chromium y WebKit | 12 + 6 pasan |
| 2026-12-07 | `863325e` | `tests/ivf-domain.test.ts` | 19 pasan |

## Siguiente paso exacto

1. Completar dominio A/C: SQL y Python sincronizados, estrategias de join, laboratorio de delegación, diferencia
   semántica que impide delegar.
2. Integrar el gate (2.2/2.3) de Sonnet y lanzar la verificación independiente 2.1/2.6.
3. Vertical B (interfaz) con Sonnet sobre el dominio.
