# Hallazgos · cierre E de Data Lineage

Revisiones independientes, re-verificaciones y rondas de corrección del Incremento E (Fase 9). Los modelos se registran tal como se **solicitaron**. Si un agente se lanzó sin modelo explícito, hereda el de la sesión directora (Opus). Los informes completos de los revisores no se versionaron. Este documento resume los hallazgos por tema, con su corrección y la prueba que la sostiene.

## Revisiones y verificaciones

| Id | Ámbito | Modelo | Base |
|---|---|---|---|
| R1 | Ingeniería de datos: motor, linaje de registro, oráculo | heredado (Opus) | `67ec30d` |
| R2 | Arquitectura del grafo y rendimiento | heredado (Opus) | `67ec30d` |
| R3 | Gobierno, pedagogía y accesibilidad | heredado (Opus) | `67ec30d` |
| R4 | QA adversarial | heredado (Opus) | `67ec30d` |
| V1 | Re-verificación del dominio | heredado (Opus) | `7d3a660` |
| V2 | Re-verificación del contenido y la interfaz | heredado (Opus) | `7d3a660` |
| V3 | Re-verificación de la ronda 2 | heredado (Opus) | `4039438` |

Las correcciones se repartieron así:
- F-dom (dominio) y F-ui (contenido e interfaz) se lanzaron con Sonnet (solicitado).
- Opus integró las correcciones e hizo los commits.

## Ronda 1 · R1–R4 → `7d3a660`

**Críticos y altos (dominio):**
- **I7, impacto potencial con falsos negativos.** Cambiar la clave de deduplicación (`txn`) alteraba el resultado sin que el impacto potencial lo previera. Ahora `dedupe` emite la arista `integration/group-key` desde la clave, y el diff efectivo compara por identidad. Pruebas: `tests/dl-b2-closure.test.ts`.
- **`rootCause` incompleto y cuadrático.** Ignoraba las filas retiradas o excluidas y tardaba ≈ 30 s con N = 10 000. Ahora incluye las candidatas con su `disposition` o declara `not-evaluable`, y memoriza claves por (ejecución, versión).
- **Oráculo desalineado.** Corregido sin compartir código con el motor: keep-last en la dimensión, `project`, claves `null` y de tipo mixto. `compareWithOracle` ya no omite comprobaciones. Pruebas: `tests/dl-b3-oracle-gen.test.ts`.
- **Reconciliación.** `normKey` ignora la versión de la regla y `related` usa el CRM de la época consultada.
- **Cotas.** El `join` tiene la cota `MAX_DERIVED_ROWS` (`fan-out-limit`) y los límites de consulta tienen techo. El estimador del laboratorio se recalibró y su rechazo ahora se aplica. Pruebas: `tests/dl-b2-limits.test.ts`.

**Críticos y altos (contenido e interfaz):**
- **Fugas bajo el candado.** Las referencias a variantes se resuelven a rótulos neutros y ninguna pregunta depende de evidencia oculta.
- **Cifras escritas a mano.** Las cifras de E3 (capítulo 5) salen del motor.
- **Incidente 3 y capítulo 10.** El incidente 3 se trata como una versión equivocada, con consulta histórica as-of en el capítulo 10.
- **OpenLineage.** El evento START no lleva estado final.
- **Accesibilidad.** Las aristas se seleccionan con teclado, el selector de rol usa flechas y se corrigió el contraste de los nodos pendientes.
- **Preguntas y conceptos.** Las preguntas exigen razonar y se corrigió la progresión de conceptos.
- **Pruebas.** Usan el estado real del almacén (se detectan mutantes) e I15, I21 e I23 se evalúan (`tests/dl-bint-matrix.test.ts`).

## Ronda 2 · V1/V2 → `4039438`

V1 y V2 encontraron cierres parciales:
- **`rootCause` seguía siendo O(N²)** con filas retiradas: 14–17 s con N = 10 000. Ahora la disposición se resuelve solo para las candidatas recortadas, `forwardMap` se memoriza y la propagación sale de la procedencia. Pasó a ≈ 177 ms.
- **I7 en keep-last y en los niveles de columna y tabla.** El potencial ahora incluye al superviviente keep-last, siembra en ambos lados y se ensancha por las aristas `filter`, `control` e `integration`. Prueba: fuzz sin falsos negativos en los tres niveles (`tests/dl-b2-round2.test.ts`).
- **Capítulo 16.** El selector decía «Variante» en lugar de «Caso» bajo el candado. `ShellHeader` recibió la prop retrocompatible `labelsAreNeutral`.
- **Rótulos que delataban escenario o incidente** en vistas y preguntas. Se añadió un barrido de fugas sobre todas las vistas de cada capítulo bajo el candado.
- **El caso K del laboratorio revelaba el mecanismo del incidente 10.** Se neutralizó y se comprobó el DOM de las vistas de investigación de los 14 casos.
- **La barra espaciadora alternaba una arista dos veces.** Corregido; además, los intentos se cuentan por modo y el máximo es de dos incidentes.
- **Laboratorio.** Se añadió la predicción `blocked`. `contributions` usa un índice de CRM.
- **Estabilidad de Vitest** bajo carga: `maxWorkers: 4` y plazos de 60 s.

## Ronda 3 · V3 → `68fd498`

V3 confirmó cerrados los hallazgos críticos y altos y dejó estos residuos medios:
- **I7 con copias idénticas.** Con 3 o más copias de una clave, el diff no distingue cuál salió y quedaban falsos negativos. Ahora el grupo de clave completo entra en el potencial (criterio en arquitectura §11, ronda 3).
- **Disposiciones falsas tras un cambio de clave.** `rootCause` alinea las filas por posición y contenido en lugar de `clave#ocurrencia`. Prueba: fuzz de suma de deltas.
- **Respuestas visibles en q5-3 y q13-2.** q5-3 se reformuló y la explicación de q13-2 pasó a la clave `catalog:why`.
- **Prueba de fugas sensible a mayúsculas.** Ahora no distingue mayúsculas ni tildes, con fragmentos recalibrados.

Evidencia de V3:
- `rootCause` tarda 48, 83 y 150 ms con N = 2 500, 5 000 y 10 000.
- El barrido del candado sobre 1 256 capturas no encontró fugas reales, y el del laboratorio, sobre 672, salió limpio.
- Playwright de Data Lineage: 226/226.

Comprobación final de Opus sobre `68fd498`: `tsc` limpio y `tests/dl-*`, 716/716 en 32 archivos.

## Estado

No queda abierto ningún hallazgo crítico, alto ni medio. Los límites aceptados están en [limitaciones.md](limitaciones.md).
