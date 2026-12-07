# Bitácora de la Fase 6 — Arquitectura Medallion

Protocolo: [metodologia-agentes.md](../metodologia-agentes.md). Especificación y diseño:
[especificacion.md](especificacion.md).

## Estado recuperable

- **Último commit estable:** `a07b949` (cierre de la Fase 5; local = `origin/main`).
- **Incremento actual:** A (recuperación, gate y especificación) → B (motor de dominio).
- **Siguiente paso exacto:** integrar la extracción de `shared/random` y el motor del Incremento B; validar los
  gates numéricos (8/4/3/1, 280.000) y los invariantes de la especificación.

## Plan vigente

| Incremento | Contenido | Responsable | Estado |
|---|---|---|---|
| A | Inventario, gate VF-01, especificación y diseño del dominio, metodología | Haiku, revisor Sonnet, Opus | Completado |
| A′ | Extracción de `mulberry32` a `src/shared/random/rng.ts` con valores dorados | Sonnet | En curso |
| B | Motor de dominio v1 (Bronze, Silver, Gold, reglas, contratos, gates, métricas, oráculo) y pruebas | Sonnet | En curso |
| C | Experiencia vertical con `SimulationShell` (capítulos 1–5 recorribles) | Sonnet; valida Opus | Pendiente |
| D | Versionado, reprocesamiento, idempotencia, esquemas, cuarentena, linaje, incidentes | Sonnet; diseño Opus | Pendiente |
| E | Capítulos 6–16, vistas especializadas, laboratorio, preguntas | Sonnet; cobertura Haiku | Pendiente |
| F | Revisiones R1–R4, correcciones, regresión, benchmarks, documentación, informe | Revisores, Sonnet, Haiku, Opus | Pendiente |

## Registro

### Incremento A

- **Contexto (Haiku, modelo solicitado: haiku):** inventario de núcleo, catálogo, contratos, pruebas, benchmarks y
  documentos. Hallazgo: hay **cuatro** copias de `mulberry32` (BvS, ETL, DQ, IvF), no tres como decían
  `preparacion-medallion.md` y `limitaciones-y-evolucion.md`. Opus comprobó que son idénticas bit a bit (el
  saneamiento de DQ, `Math.trunc` y luego `>>> 0`, da la misma semilla que `>>> 0` para cualquier número).
- **Estado Git inicial:** `main`, HEAD = `origin/main` = `a07b949`, árbol limpio.
- **Gate VF-01 (revisor independiente, modelo solicitado: sonnet):** **cerrado**. Chromium y WebKit; 1280×720,
  1366×768 y 1920×1080; capítulos 1, 8, 12, 13 y 15; Presentación y Exploración. El bloque Estimado entra completo en
  su contenedor en las 60 combinaciones; foco y escala extrema correctos. Nuevo hallazgo preexistente **VF-10**
  (panel docente sobre las métricas a 1920×1080 en Exploración), diferido a la regresión final. El spec de
  verificación era temporal y no se conservó.
- **Decisiones de Opus:** dominio y contratos en [especificacion.md](especificacion.md); extraer el PRNG a `shared`;
  no extraer `PlanDiagram` ni la vista de linaje por ahora; los agentes no hacen commits.

## Limitaciones aceptadas heredadas

Firefox bloqueado en el entorno local; lectores de pantalla sin validación manual; proyector físico no evaluado;
deuda baja de IvF; imports dinámicos de pruebas sin inestabilidad reproducida.
