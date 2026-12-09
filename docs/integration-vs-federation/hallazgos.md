# Hallazgos · Integración vs. Federación

Registro de las cuatro revisiones independientes del incremento E (solo lectura, en paralelo):

| Revisión | Perspectiva |
|---|---|
| R1 | Ingeniería de datos distribuidos |
| R2 | Sistemas distribuidos y gobernanza |
| R3 | Frontend, pedagogía y rendimiento |
| R4 | QA adversarial |

Ninguna revisión reportó hallazgos críticos.

Estados:

- **Corregido**: con prueba automática.
- **Aceptado**: documentado en [limitaciones.md](limitaciones.md).
- **Decisión**: se mantiene por diseño.

Commits de corrección:

- `d0daf24`: dominio y núcleo.
- `7089c3b`: interfaz y contenido (agente de interfaz, verificado por el director).
- `f1dd8a6`: hallazgos de la verificación independiente final (VF-01 y observaciones bajas).

## Altos

| Id | Hallazgo | Estado | Cobertura |
|---|---|---|---|
| R2-01 / R4-10 | El incidente 12 nunca se cancelaba: su presupuesto de 1.000 ms quedaba por encima de la latencia estimada (641,5 ms). | Corregido: `LATENCY_BUDGET_MS = 500`, usado en la descripción y en la comprobación. | `ivf-advanced` R2-01 |
| R3-01 | A 1280×720 el panel lateral tapaba el bloque «Estimado» de las métricas. | Corregido: las métricas terminan donde empieza el panel. | E2E de geometría |
| R4-01 | El capítulo 15 mostraba «◆ mejor cifra» y `data-best` bajo candado. | Corregido: clave `hybrid:best` en `reveals`. | `ivf-module` y E2E de candado |
| R4-06 | El SQL y el pandas ilustrativos omitían `dimFilter` (`city = 'Bogotá'`). | Corregido: el filtro va en el CTE de la dimensión o en el ON, antes del join. | `ivf-code` R4-06 |

## Medios

| Id | Hallazgo | Estado |
|---|---|---|
| R1-01 | Agregación parcial con un agrupamiento de hechos distinto de la clave del join: se perdía el agrupamiento. | Corregido: no se delega y se explica (`ivf-review-fixes`). Aceptado como límite del modelo: no hay claves compuestas. |
| R1-02 / R1-03 / R1-04 | Errores de texto. Latencia del capítulo 15. | Corregidos (interfaz). |
| R2-02 | La materialización no autoriza. | Aceptado: la autorización está en la entrada de la consulta. Se acotó la afirmación del comentario de `security.ts`. |
| R2-03 | El detalle ignoraba fuentes caídas y timeout. | Corregido: `SecureOutcome.error`, mostrado en `SecurityView`. |
| R2-04 | `secureExecute` admitía `ignoreSemantics`. | Corregido: la ruta segura lo fuerza a `false`. |
| R2-05 | La disponibilidad del capítulo 15 comparaba políticas asimétricas. | Corregido: deja de ser criterio y se muestra por fila con su política. |
| R3-02 | Identificadores en inglés. | Corregido en estrategias, sistemas y notas. Quedan textos internos del dominio que no pasan por `format.ts`. |
| R3-03 | La tipografía de Presentación apenas cambiaba. | Corregido: ×1,2, sin desbordamiento a 1280×720 en el capítulo 8. No se verificó en todos los capítulos. |
| R3-04 / R3-05 | Código, métricas y reloj atados al plan del capítulo 1. Métricas demasiado altas. | Corregidos: rótulo «plan del escenario». Métricas ≤ 30 % del alto en compacto. |
| R3-06 | `QuestionCard` enfocaba «Revelar»: Espacio revelaba la respuesta. | Corregido en el núcleo (E2E `shell` R3-06). |
| R3-07 | Las preguntas no registran predicciones. | Aceptado: es una limitación de la plataforma. |
| R4-02 / R4-03 / R4-05 | Fugas del candado en los capítulos 9 y 6 y en títulos y `data-variant`. | Corregidos: claves `fresh:verdict` y `semantic:verdict`, y se omite la variante bajo candado. |
| R4-07 | El código del capítulo 13 no salía de la consulta efectiva. | Corregido: `securityCode` usa `authorize(...).query`. |
| R4-08 | `authorize` no revisaba columnas personales en los mapas de hechos. | Corregido. |
| R4-09 | El linaje de «Sin correspondencia» omitía el CRM. | Corregido. |

## Bajos e informativos

| Id | Hallazgo | Estado |
|---|---|---|
| R1-05 | Empates y redacción del laboratorio. | Parcial: empates corregidos. La redacción del `insight` de `pushdownLab.ts` queda igual. |
| R1-06, R1-07, R1-08, R1-09, R1-11, R1-12 | Marca `pushed`, orden de claves, validación de tipos del filtro, `NaN` en `lookupBatch`, inicio de la consulta de integración, tipo en min/max. | Aceptados: no alteran las cifras de los escenarios. Quedan como deuda del dominio. |
| R1-10 | Concordancias («3 → 1 filas», «enmascaradas»). | Corregido donde se detectó. No se hizo un barrido completo. |
| R2-06, R2-13 | Semántica de la integración con fuente caída. Huecos de clasificación. | Aceptados (modelo educativo). |
| R2-07 | El indicador no declaraba la antigüedad. | Corregido: «datos de t = N s». |
| R2-08 | Los reintentos no sumaban la latencia del primer intento. | Corregido (incidentes 10 y 16). |
| R2-09 | La nota de seguridad era incondicional. | Corregido. |
| R2-10 | El gestor sustituía en silencio un filtro propio. Errores sin auditoría. | Corregido: deniega, y el error queda auditado. |
| R2-11 | `totalsOf` de una ejecución fallida da 0. | Aceptado: los llamadores comprueban antes el estado. |
| R2-12 | `stateAt` con una actualización sin efecto incrementa la versión. `latencyFactor` negativo. | Aceptado: el factor ya se acota a ≥ 0 en el ejecutor. |
| R3-08 | Objetivo sin `title`. | Sin cambios: `ShellHeader` ya lo tenía. |
| R3-09 | Controles segmentados duplicados. | Aceptado (visual). |
| R3-10 | Reloj del laboratorio. | Corregido junto con R3-04. |
| R4-04 | Marcas de estado de los capítulos 12 y 14 bajo candado. | Decisión: son evidencia y siguen visibles. |
| R4-11 | Una revocación con `NaN` concedía acceso. | Corregido: se deniega por defecto. |
| R4-12 | `JSON.stringify` dependía del orden de claves. | Corregido: JSON canónico. |
| R4-13 | Tipo de groupBy y NULL → 0. | Aceptado. |
| R4-14 | El candado en `sessionStorage` es pedagógico, no de seguridad. | Aceptado (limitaciones). |
| R4-15 | Informativo. | Sin acción. |

## Hallazgo de la regresión

- **`etl-module` · «recortan las listas largas»**: superó el límite de 5 s en el suite completo. Pasaba aislada
  (29/29).
- **Causa**: un `import()` dinámico de `components/format` se transformaba en frío dentro del tiempo de la prueba.
- **Corrección**: import estático, con las mismas aserciones.
- **Verificación**: suite completo 649/649 en dos ejecuciones seguidas.

## Verificación independiente final (sobre `7089c3b`)

Tres agentes que no implementaron lo que revisan, en paralelo y con pruebas propias temporales (`zz-*`) que borraron
al terminar.

| Hallazgo | Verificador | Veredicto | Evidencia |
|---|---|---|---|
| R2-01 / R4-10 | Dominio | Verificado con observaciones bajas | La misma constante en la descripción y en la comprobación. `cancelar` → cancelado y `fallar` → fallido, ambos con `total: null` e indicador «Sin cifra (…)», nunca 0. Latencia 500 ms. Límite estricto (`>`): con la estimación exactamente en 500 ms la consulta se completa; con 500,01, se cancela. La interfaz muestra «✕ cancelado» |
| R4-06 | Dominio | Verificado | El SQL generado se ejecutó **dentro de la prueba del verificador** con `node:sqlite`: 120 combinaciones de 3 catálogos (base, ciudad nula, comilla en el valor), LEFT e INNER, 5 filtros de dimensión, con y sin filtro de hechos, en integración y federación. 0 divergencias frente a `run()` y `referenceResult`. El filtro de dimensión nunca queda en el WHERE posterior al join. La aplicación no ejecuta el SQL: sigue siendo ilustrativo |
| R3-01 | Interfaz | Verificado con observaciones | Chromium y WebKit a 1280×720, 1366×768 y 1920×1080, 20 estados cada uno: capítulos, modos, A+, paneles. Intersección nula con el panel lateral y 0 de 9 puntos tapados (`elementFromPoint`). Capturas inspeccionadas |
| R4-01 | Interfaz | Verificado | Se recorrió el `outerHTML` completo de `.app` buscando `mejor`, `◆`, `best`, `gana` y `recomend`: 0 coincidencias con candado, en ambos navegadores, con criterios, variantes, paneles y recarga. Sin candado hay 18, y con respuestas autorizadas vuelven. Las cifras para responder siguen visibles. `hybrid:best` está solo en `reveals` |
| Independencia de dominio | Dominio | Verificado | Se crearon a propósito una importación entre simuladores y un ciclo: fallaron 4 pruebas de las guardas. Tras borrarlos: 26/26 |
| D-5 (Data Quality) | Focalizado | Verificado | 14 fragmentos medidos con `getClientRects`, una línea cada uno. 56 celdas de la bitácora revisadas, en 1280 y 1920, Chromium y WebKit |
| Movimiento reducido | Focalizado | Verificado | 4 simuladores × 3 preferencias × `reduce` / `no-preference`. Texto y estado lógico idénticos entre preferencias |
| R3-06 | Focalizado | Verificado | 4 simuladores × 2 navegadores. Al abrir una pregunta, entrar en evaluación o abrir una pregunta con candado, Espacio e Intro no revelan ninguna respuesta |

### Hallazgos de la verificación

| Id | Severidad | Hallazgo | Estado |
|---|---|---|---|
| VF-01 | Baja-media | En Presentación compacta (1280×720, 1366×768) el bloque «Estimado» quedaba recortado dentro del panel de métricas (40 px). Lo introdujo el límite del 30 % de R3-05 | Corregido en `f1dd8a6`: en Presentación las métricas toman el alto de su contenido, con tope del 50 %. Hay E2E nueva en Chromium y WebKit, y la captura se inspeccionó. **Verificación independiente (Fase 6, gate inicial, sobre `a07b949`):** revisor Sonnet distinto del implementador; Chromium y WebKit; 1280×720, 1366×768 y 1920×1080; capítulos 1, 8, 12, 13 y 15; Presentación y Exploración. El rectángulo del bloque Estimado queda dentro de su contenedor en las 60 combinaciones, sin solape con el panel lateral ni con los controles; la región recibe el foco con Tab y el contorno es visible. Con escala extrema (Presentación + tipografía ×1,4) el bloque se desplaza dentro de su región y se alcanza completo. **Cerrado** |
| VF-02 | Baja | La latencia del incidente 12 aparecía como «641.504 ms» | Corregido: «641,5 ms» |
| VF-03 | Baja | Con `fallar` no se decía cuándo se emite el error. El límite de igualdad no estaba documentado | Corregido: «al agotarlo…». En el código consta que «supera» significa estrictamente mayor |
| VF-04 | Baja | El pandas ilustrativo con `!=` conservaba los nulos (`NaN != v`) | Corregido: `& .notna()` |
| VF-05 | Baja, latente | El resultado cancelado adjunta en `runs` la ejecución que se habría completado | Aceptado y documentado en el código: la cifra publicada es `total`, que es null, y ningún consumidor publica `runs` |
| VF-06 | Baja | Con INNER, un cliente emparejado con ciudad nula se rotula «Sin correspondencia» en el motor y como NULL en el SQL | Aceptado: las cifras coinciden y los datos base no lo alcanzan |
| VF-07 | Informativo | El SQL de federación escribe el filtro de dimensión en el CTE de la fuente aunque el planificador lo evalúe en el motor | Aceptado: el EXPLAIN muestra dónde se evalúa |
| VF-08 | Informativo | `extensibility.test.ts` enumera los 4 simuladores. Un quinto quedaría cubierto por la guarda genérica de `shared-core.test.ts`, no por esa lista | Aceptado: actualizar la lista al añadir un simulador. **Cerrado en la Fase 7 (2026-12-08):** la lista de `tests/extensibility.test.ts` ya incluye `medallion` |
| VF-09 | Observación | Batch vs. Stream en WebKit: con el foco en el panel lateral, Espacio cerró la pregunta proyectada sin revelarla, por el atajo de reproducción | Sin acción: no revela nada |
| VF-10 | Baja-media, preexistente | Detectado en el gate de la Fase 6. A 1920×1080, en Exploración y con el panel docente abierto (capítulos 8 y 15, Chromium y WebKit), el panel docente (≈340 px) se superpone al panel de métricas y tapa la columna izquierda del bloque «Observado». No lo introdujo `f1dd8a6`: el desplazamiento de `.metrics` en `ivf.css` solo contempla el panel lateral derecho. En compacto no ocurre porque los paneles se excluyen | Diferido a la regresión final de la Fase 6 (corrección CSS acotada). Mientras tanto basta cerrar el panel docente **Resuelto en la Fase 7 (F7-G03).** Reproducido con medición geométrica en Chromium y WebKit a 1920×1080 (capítulos 8 y 15, Exploración, panel docente y métricas abiertos). Causa exacta: entre 1900 y 2299 px de ancho la maquetación es amplia (`roomy`) pero el panel docente es un cajón superpuesto (`.app.drawer-over .drawer`, `position: absolute; left: 0`, ≈340 px, `sim-shell.css`) y `.metrics` seguía ocupando todo el ancho de `.stage-col`, de modo que el cajón cubría su columna izquierda (el bloque «Observado»). Con ≥ 2300 px el cajón se acopla y no hay solape; en compacto la política de paneles los excluye. Corrección: en `styles/ivf.css`, `&.drawer-over.with-drawer:not(.compact) .stage-col .metrics { margin-left: min(calc(340px * var(--scale)), 44vw); }` (mismo ancho que el cajón; sin cambiar tipografía ni `src/shared`). Prueba: `e2e/ivf-layout.spec.ts` (Chromium y WebKit; 1280×720, 1366×768, 1920×1080, 2560×1440 y 3840×2160; capítulos 8 y 15; panel docente abierto y cerrado): sin intersección entre `.drawer` y `.metrics`, «Observado» a la derecha del cajón y dentro del área visible; falló en 1920×1080 antes del cambio y pasa después. |
