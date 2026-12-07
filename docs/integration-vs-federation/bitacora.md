# Bitácora — Fase 5: Integración vs. Federación de Datos

- **Base:** `094fa3d`, cierre de la Fase 4.
- **Commit final de código y pruebas:** `5cff12d`.
- **Estado:** cerrada. El veredicto y su fundamento están en el informe de cierre.

## Reparto del trabajo

- **Opus 5.5** (sesión principal, director técnico):
  - especificación y dominio completo (motor, planificador, ejecutor, referencia, vigencia, caché, seguridad, linaje,
    incidentes, costos, diferencia semántica);
  - cambios del núcleo (movimiento, Espacio sobre casillas, foco de `QuestionCard`);
  - correcciones de dominio de las revisiones y VF-01;
  - integración, regresiones, documentación y commits.
- **Sonnet** (subagentes):
  - gate de la Fase 4 (evidencia y respuesta, FE-12);
  - interfaz, contenido y E2E de los 16 capítulos, más `code.ts`, `joins.ts` y `pushdownLab.ts`;
  - correcciones de interfaz de las revisiones (`7089c3b`).

  El director verificó cada incremento.
- **Revisores y verificadores independientes**, agentes distintos de los implementadores:
  - cuatro revisiones (R1–R4) del incremento E;
  - tres verificadores en el cierre: dominio, interfaz y focalizado.
- Las asignaciones de modelo son las configuradas en los agentes. El entorno no permite verificarlas de forma
  independiente.

## Hitos

| Hito | Commits |
|---|---|
| Núcleo: movimiento reducido auto / sin / con animación | `f8a4a70` |
| Especificación y motor base | `863325e` |
| Vigencia, caché, seguridad, linaje, incidentes y costos | `56c1edc` |
| Documentación del dominio | `48968b8` |
| Código ilustrativo, joins y laboratorio de delegación; benchmark del motor | `99ddb88`, `1357e36` |
| Gate de la Fase 4 (Data Quality) | `557ce35`, `abc3563`, `b8ea782`, `b49d6ff`, `efe4fe5` |
| Interfaz, capítulos 1, 3 y 4 | `ecf6e8c` |
| Interfaz, capítulos 2 y 5–8 | `2a5a936` |
| Diferencia semántica (colación ci-ai) | `3bc6768` |
| Interfaz, capítulos 9–12 | `10f949c` |
| Núcleo: Espacio sobre casillas | `07202ad` |
| Saneamiento de costos, glosario y prueba de movimiento | `b152152` |
| Interfaz, capítulos 13–16 | `2042f68` |
| Benchmark de interfaz y comprobaciones de build, CSP y auditoría | `d719594` |
| Arquitectura, guía docente y banco de preguntas generados | `31fd5d1` |
| Correcciones de las revisiones R1–R4: dominio y núcleo | `d0daf24` |
| Correcciones de las revisiones R1–R4: interfaz y contenido | `7089c3b` |
| **Push a GitHub** (`origin/main`, rama nueva con seguimiento), autorizado por el usuario | Hasta `7089c3b` |
| Verificación final: VF-01 y observaciones bajas | `f1dd8a6` |
| Documentación general y preparación de Medallion | `e0e95da` |
| Regresión final: `library.spec` al día con el catálogo | `e590628` |
| Regresión final: imports estáticos en `etl-module` | `5cff12d` |
| Documentación de cierre | Commit posterior a `5cff12d`, solo documentación y capturas |

## Gate de la Fase 4 (Data Quality)

**Cerrado.** Lo verificó un agente independiente y quedó registrado en
[../data-quality/hallazgos.md](../data-quality/hallazgos.md):

- D-1, D-2 y D-6: verificados.
- D-5: corregido en dos pasos (`b8ea782`, `b49d6ff`). Se volvió a verificar de forma independiente en el cierre de la
  Fase 5: 14 fragmentos en una sola línea, en 1280 y 1920, Chromium y WebKit.
- D-3 y D-4: aceptados como residuales.

## Revisiones y verificación

- **Revisiones R1–R4**, sobre `2042f68`: 0 críticos y 4 altos (R2-01, R3-01, R4-01, R4-06). Todos se corrigieron en
  `d0daf24` y `7089c3b` y se verificaron de forma independiente en el cierre. Detalle en [hallazgos.md](hallazgos.md).
- **Hallazgos nuevos de la verificación final:** VF-01 (baja-media) se corrigió. Lo verificó solo su implementador,
  con E2E y una captura inspeccionada. VF-02 a VF-04 se corrigieron y VF-05 a VF-09 se aceptaron.

## Pruebas ejecutadas (resumen)

| Fecha | Commit | Ejecución | Resultado |
|---|---|---|---|
| 2026-12-07 | `094fa3d` | Vitest, baseline | 422 pasan |
| 2026-12-07 | `2042f68` | E2E ivf, Chromium + WebKit | 351 pasan, 1 omitida |
| 2026-12-07 | `7089c3b` | Vitest completo / E2E ivf | 649/649 (×2) / 363 pasan, 1 omitida |
| 2026-12-07 | `e0e95da` | Regresión completa 1 | E2E: 4 fallos en `library.spec` |
| 2026-12-07 | `e590628` | Regresión completa 2 | Vitest: 2 timeouts en `etl-module` |
| 2026-12-07 | `5cff12d` | **Regresión completa 3 (válida)** | Typecheck limpio; Vitest 651/651; E2E 1539 pasan, 0 fallan, 3 omitidas; build correcto; audit 0 / 0 |
| 2026-12-07 | `5cff12d` | Compilación normal en Chromium y WebKit | 4 simuladores, CSP efectiva, 0 ganchos, 0 peticiones externas |
| 2026-12-07 | `5cff12d` | Benchmarks del dominio y de la interfaz | Sin regresión |

Detalle en [pruebas.md](pruebas.md) y [benchmarks.md](benchmarks.md).

## Pendientes que pasan a fases posteriores

- Firefox, lectores de pantalla y zoom real: sin verificar en este equipo.
- Las preguntas no registran predicciones (R3-07). El candado de evaluación es pedagógico (R4-14).
- Deuda baja del dominio: R1-06 a R1-12, R2-06, R2-11 a R2-13, R4-13, VF-05 a VF-07 (ver [limitaciones.md](limitaciones.md)).
- Medallion: evaluación en [../preparacion-medallion.md](../preparacion-medallion.md). La Fase 6 no se inició.
