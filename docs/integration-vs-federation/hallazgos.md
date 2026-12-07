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
- Commit de interfaz posterior, registrado en la [bitácora](bitacora.md).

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

## Verificación independiente

Pendiente: un verificador independiente revisa las correcciones de los hallazgos altos. Su resultado se añade aquí.
