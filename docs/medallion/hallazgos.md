# Medallion — registro de hallazgos (Fase 6)

Revisiones independientes del Incremento F sobre `d04a99a`:

- R1: Data Engineering
- R2: Quality y Governance
- R3: Frontend, Pedagogía y Rendimiento
- R4: QA adversarial

Las cuatro las hicieron agentes Sonnet que no participaron en la implementación. Los hallazgos anteriores (VB-01…VB-14,
N1…N6, VC-01/02) están en [bitacora.md](bitacora.md).

Veredictos de ámbito:

| Revisión | Veredicto |
|---|---|
| R1 | Aprobado con observaciones |
| R2 | Aprobado con reservas |
| R3 | Aprobado con reservas |
| R4 | Condicionado |

Hallazgos: 0 críticos, 1 alto.

Lotes de corrección:

- **D:** dominio (`domain/**` salvo `code.ts`) y pruebas de dominio.
- **C:** contenido (`content/**`, `domain/code.ts`, listados `components/views/*Code.ts`, glosario).
- **U:** interfaz (`components/**` salvo los listados, `styles/**`, `app/`, `state/`, `src/shared/ui`, pruebas de
  interfaz y E2E).

## Decisiones y asignación

| Id | Sev. | Resumen | Decisión de Opus | Lote |
|---|---|---|---|---|
| R2-01 | **Alta** | Fuente que nunca entrega → «Cobertura completa» | Fuentes esperadas desde el contrato o las fuentes declaradas, no desde lo observado; una fuente sin recepción es `insufficient-evidence`. Requiere verificación independiente. | D |
| R2-02 | Media | I18 / `GC-CLASIFICACION` exceptuable o retirable por contrato | No exceptuable; `validateContractSet` exige las condiciones de gobernanza; `authorizedBy` validado contra `ROLES` | D |
| R2-03 | Media | Avisos promovidos no rotulan Gold | `qualityStatus` sobre los checks de los tres gates | D |
| R2-04 | Media | Importe no interpretable entra a Silver y suma 0 | Retención técnica con `parseAmount === null` en todo conjunto de reglas; `SILVER_SCHEMA` validado en Silver→Gold | D |
| R2-05 | Media | Cuarentena «Ya no incumple» con excepción | Estado o evento «exceptuado» con `grantId`; el incumplimiento sigue visible | D |
| R2-06 | Media | Eliminación controlada deja copias en `run.request` | Depurar los payloads restringidos de las copias de `request`, o registrar la copia residual como evidencia | D |
| R2-07 | Media | Duplicado excedente como contribuyente confirmado | `duplicate-of` y `corrected-by` fuera de los contribuyentes de valor; rotulados «relacionado» | D |
| R2-08 | Media | Rechazados y retenidos sin linaje | Nodos `quarantine-entry` / `held` con aristas `rejected-by` hacia la regla | D (U lo muestra) |
| R2-09 | Media | Producto parcial rotulado completo; `incompleteProducts` engañoso | Separar completitud de fuentes y cobertura de registros; métrica de publicados incompletos | D + U |
| R2-10 | Media | `require-review` sin contenido revisable | Conservar el candidato inspeccionable con responsable; sin flujo de aprobación completo (limitación declarada) | D |
| R2-11 | Baja | Acciones privilegiadas sin autoridad; `at` sin validar | `canPerform(role, acción)` y validación de `at` (también R4-05) | D |
| R2-12 | Baja | Linaje de versiones impreciso | Nodo de acción (restauración y rollback) y versión de la regla por Silver | D |
| R2-13 | Baja | Umbral omitido fail-open | Exigir `threshold` donde aplique | D |
| R2-14 | Baja | Conceptos declarados que el motor no produce | Declararlos como limitación en los capítulos 6 y 7 | C |
| R2-15 | Baja | Cuarentena con una sola regla por registro | Registrar todas las reglas incumplidas por entrada | D |
| R2-16 | Baja | Seudonimización anulada dentro de Silver | Declararlo en el capítulo 14 | C |
| R4-01 | Media | N1: contienda con ganador rechazado sin evidencia y distinta de la ejecución desde cero | Considerar rechazados y cuarentena de la base al detectar contiendas por clave, o forzar reconstrucción | D |
| R4-05 | Baja | `at` inválido en restauración, rollback y retención | Igual que R2-11 | D |
| R4-06 | Baja | `record-id-conflict` deja la fuente en `missingSources` | Una entrega con rechazo técnico parcial cuenta como entregada; las filas rechazadas son evidencia de calidad | D |
| R4-07 | Baja | Catálogo o corrección repetidos descartados en silencio | Incidente informativo | D |
| R4-08 | Baja | `labAccept` lanza con un Proxy hostil | `try/catch` y ajuste registrado | D |
| R4-09 | Baja | `locations` con `__proto__` | `Map` u objeto sin prototipo | D |
| R4-10 | Baja | `entryId` de cuarentena no único | Id único y estable | D |
| R4-11 | Info | `at` de 1e15 aceptado | Se acota a `Number.MAX_SAFE_INTEGER`; sin más cambios | D |
| R1-01 | Media | SQL de migración actualiza Bronze | Migración sobre Silver o vista derivada; Bronze no se actualiza | D (`schema.ts`) |
| R3-02 | Baja | «1 filas persistidas» | Pluralizar | D |
| R1-02 | Media | Narrativa del cap. 6 con contrato @1.0 en la variante 2.0 | Derivar el contrato de `manifest.contractVersions` | C |
| R1-03 | Media | Absolutos sobre Bronze | Reescribir según R1 («no interpreta ni corrige; exige estructura técnica»; retención como gobernanza) | C |
| R1-04 | Media | SQL de Backfill sin reglas | Pasar por una vista validada; `batch_id` | C |
| R1-05 | Media | Glosario: Gold solo agrega | Redefinir (agregados o detalle) | C |
| R1-06 | Baja | Glosario desalineado (recepciones, manifiesto, Silver, cuarentena, checkpoint, idempotencia) | Alinear con el motor | C |
| R1-07 | Baja | q6-3 incorrecta | Corregir | C |
| R1-08 | Baja | YAML y SQL de contratos incompletos | Generar el YAML desde `CONTRACTS_V1`; tabla por contrato | C |
| R1-09 | Baja | Listados no ejecutables o incoherentes | Corregir cada caso | C |
| R1-10 | Baja | Duplicado apartado antes de validar | Decisión del escenario; añadir la limitación y no llamar «válido» a R03 | C |
| R1-11 | Baja | Cap. 11 contradictorio sobre el tiempo del dato | Matizar | C |
| R1-12 | Baja | Omisiones §7 (cloud, capas lógicas, límites reales de Time Travel) | Notas en caps. 1, 3 y 11 y en el glosario | C |
| R1-13 | Baja | «Bronze conserva las recepciones» | «El registro de recepciones conserva…» | C |
| R1-14 | Baja | Payload rechazado no se conserva | Decisión del escenario; limitación sobre la zona de rechazo | C |
| R3-11 | Baja → **obligatoria** | Conclusiones y limitaciones solo visibles para el docente | Campos `conclusion: string`, `limitations: readonly string[]` y `prerequisite?: string` en `Chapter` (C los rellena en los 16 capítulos); la narrativa los muestra al final (U) | C + U |
| R3-12 | Baja | Prerrequisitos no declarados | Campo `prerequisite` en los caps. 4, 5, 8 y 13 | C |
| R3-01 | Media | «Objetivo:» truncado | Núcleo compartido: dos líneas con recorte y texto completo en la pestaña Explicación. Regresión de los cinco simuladores. | U |
| R3-03 | Media | Texto SVG desbordado | Abreviar o `textLength`; chips en dos filas | U |
| R3-04 | Media | Presentación sin reducción de carga | En Presentación, panel lateral cerrado por defecto y métricas esenciales | U |
| R3-05 | Media | Narrativa bajo el pliegue a 720p | Tarjeta con alto mínimo o versión de una línea | U |
| R3-06 | Media | axe `scrollable-region-focusable` | `tabIndex={0}`, `role="region"` y `aria-label` | U |
| R3-07 | Media | Foco perdido al cerrar el inspector; Escape no cierra | Restaurar el foco al origen y cerrar con Escape | U |
| R3-08 | Media | Cap. 16: transporte y métricas contradictorios | Rotular «no aplica» u ocultarlos en el laboratorio | U |
| R3-09 | Media | Desbordes a 2560 y 3840 | Anchos en `em`, `overflow-wrap`, selectores al contenido | U |
| R3-10 | Baja | Letra < 11 px | Mínimo 12 px | U |
| R4-02 | Media | El retroceso no restaura la vista exacta (claves React duplicadas) | Claves únicas en la narrativa y revisar el resto | U |
| R4-03 | Media | Fuga bajo candado en `bf-lifecycle` y `ver-compare` | Mismo patrón que VC-02: diferir hasta el final y ocultar bajo candado, salvo la evidencia declarada | U |
| R4-04 | Baja | Nombres de variante reveladores | Rótulos neutros bajo candado | U |
| R4-12 | Info | Resultados del laboratorio visibles bajo candado | Decisión: el laboratorio es un experimento activo; las predicciones no se evalúan con candado. Se declara. | — |

## Verificación independiente del lote D (revisor Sonnet sin participación previa)

- **CERRADOS:**
  - **R2-01 (alta):** unos 90 ataques deterministas, 6.000 cadenas, 30.388 comprobaciones de completitud y 0 casos
    «completo» con una fuente ausente.
  - R2-02, R2-03, R2-04, R2-05, R2-07, R2-08, R2-09 y R2-10.
- **Residuos (lote D2):**
  - **R4-01b (media):** el delta trae una clave con mejor precedencia que el ganador de la base y resulta inválido. La
    ejecución desde cero cambia la suerte de la base (pasa a duplicado) y APPEND no lo detecta. En 8.000 cadenas
    aparecieron 106 divergencias, todas de esta familia.
    - **Diseño:** se reconstruye si la ejecución desde cero cambiaría la suerte de algún registro de la base, porque su
      ganador fue rechazado o retenido o porque el delta tiene mejor precedencia. La excepción deliberada (440.000)
      queda limitada al caso en que la base conserva el ganador.
  - **R2-06 (media):** la retención no depura las copias de entregas que no llegaron a Bronze ni las de ejecuciones
    fallidas. **Diseño:** depurar los atributos restringidos en todas las copias de `run.request`.
- **Bajos (lote D2):**
  - Una fuente con todas sus filas rechazadas técnicamente o con una entrega vacía cuenta como
    `insufficient-evidence`. Un rechazo técnico parcial sigue contando como entregada.
  - La nota de completitud registra el recorte por `expectedSources`.
  - `ReviewInfo` también en el `confirmPartial` pendiente.
- **Sin cambio (decisión de Opus):** la lista de fuentes faltantes de una versión `unchanged` describe los datos con que
  se construyó esa versión. Es correcta y se documenta. `corrected-by` como «relacionado» se mantiene: la corrección
  se trata como evidencia y la contribución de valor la aporta el registro corregido.

## Verificación independiente del lote D2 (revisor Sonnet sin participación previa)

- **R4-01b: CERRADO.** El arnés diferencial cubrió unas 120.000 comparaciones APPEND frente a la ejecución desde cero.
  También se ejecutaron 352 ataques deterministas, 4.000 configuraciones de laboratorio y 4.486 cadenas contra el
  oráculo. No quedó ninguna divergencia fuera de la excepción `cross-batch-business-duplicate`. En esa excepción, la
  diferencia son exactamente las filas excedentes registradas en `crossBatchDuplicates`.
- **R2-06: CERRADO.** Se probaron 15.000 retenciones (`keepVersions` de 0 a 100) con entregas fallidas, conflictos y
  Bronze vacío. Solo quedaron copias restringidas justificadas por `keepVersions`.
- **Completitud: CERRADA.** En 20.572 comprobaciones no hubo ningún producto completo con una fuente esperada sin filas
  persistidas en Bronze.
- **Residuos (lote D3, baja):**
  - **D3-a:** la retención conserva una copia por `evento|registro` aunque su payload restringido difiera del que
    persistió en Bronze (reentrega con otro email). **Diseño:** conservar la copia solo si su payload restringido coincide
    con la fila vigente.
  - **D3-b:** una entrega de la fuente X con filas cuya fuente declarada es Y se cuenta como recepción de X. **Diseño:**
    rechazar técnicamente la fila cuyo `sourceId` no coincide con el de la entrega (`source-mismatch`), para que la
    recepción solo se acredite con filas propias.
- **Decisión declarada (sin cambio):** `RESTRICTED_ATTRIBUTES` = email y documento, coherente con
  `ATTRIBUTE_CLASSIFICATION`. Un atributo no declarado no se depura. Esto se documenta en las limitaciones.
  **Resolución posterior (2026-12-08, Fase 7, F7-G05):** esta decisión quedó superada. La eliminación controlada ya no usa una lista fija: depura todo atributo con `classify(k) === 'restricted'`, incluidos los no declarados, que fallan cerrado (`isRestrictedAttribute` en `domain/governance.ts`). `RESTRICTED_ATTRIBUTES` es ahora una lista derivada de `ATTRIBUTE_CLASSIFICATION` y solo informativa.

## Discrepancias detectadas al documentar (Fase F)

| # | Discrepancia | Decisión |
|---|---|---|
| DOC-01 | `schema.ts` `viewName` usaba `/W/g` en lugar de `/\W/g`: las vistas de migración sobre Bronze conservaban el punto (`v_bronze.ventas_raw_…`). | **Corregido** (prueba primero en `medallion-adversarial`: el nombre de la vista debe ser un identificador simple). |
| DOC-02 | La spec §14 lista la métrica «contratos satisfechos», que `metrics.ts` no calcula. | Desviación declarada: el estado de los contratos se ve por gate (checks SG-*) y no como métrica agregada. |
| DOC-03 | La spec §5 menciona un `kind` de regla `type`. | Desviación declarada: los tipos se validan en el contrato (FieldSpec). Las reglas usan `amount-range` y `amount-min`. |
| DOC-04 | Linaje de tabla y columna (spec §5). | Desviación declarada: el motor calcula el linaje por registro. La vista muestra el linaje de tabla y columna como **declarado**, no calculado. |
| DOC-05 | La spec D.1 dice que Silver seudonimiza al cliente; Silver conserva `customerId` junto a `customerToken`. | Limitación declarada (capítulo 14): `customerId` es una clave de negocio `internal`. El dato personal es email y documento. |
| DOC-06 | Hay módulos y campos que la spec §5 no prevé (`authority.ts`, `classification.ts`, `freeze.ts`, `safe.ts`, `scenarios.ts`, `labReference.ts`, `GateDecision.exceptions`). | Aceptado: salieron de las revisiones R1–R4 y están documentados en `dominio.md`. |
| DOC-07 | El comentario «Decisión a validar por Opus» en `governance.ts` quedó obsoleto. | **Corregido**. |
| DOC-08 | `authorizedBy = 'steward-ventas'` no figura en `ROLES`. | Sin cambio: es el identificador de la persona responsable, con rol `data-steward`, no un rol. Las concesiones de excepción sí validan el rol. |
| DOC-09 | La capacidad aparece como provisional en la bitácora y en la spec. | Se resuelve con `benchmarks.md`: 5.000 registros como capacidad oficial y 10.000 como experimental (medidos en Node). **Estado posterior (2026-12-08, Fase 7, F7-G01):** la capacidad también está medida en la interfaz (Chromium, compilación de producción): 5.000 registros oficial y 10.000 experimental; ver `benchmarks.md`. |
| DOC-10 | No hay una prueba que mantenga sincronizados la guía docente y el banco de preguntas con el código (IvF sí la tiene: `ivf-docs.test.ts`). | Limitación declarada. Queda como mejora para una fase posterior. **Corregido en Fase 7 (F7-G02):** `tests/medallion-docs.test.ts` genera `guia-docente.md`, `preguntas.md`, `capitulos.md` y `escenarios.md` desde el código (`UPDATE_MED_DOCS=1 npx vitest run medallion-docs`) y falla si alguno quedó viejo; además comprueba que cada capítulo tenga guía y pregunta, que los ids de pregunta y de variante sean únicos, que las claves `evidence` y `reveals` existan y que los escenarios referenciados estén registrados. El material que no está en el código pasó a `guia-general.md` (no generado, sin cifras). |
| DOC-11 | Las cifras de benchmark de la bitácora difieren de las de `benchmarks.md`. | Sin cambio: la bitácora conserva el valor de la medición histórica. La cifra vigente es la de `benchmarks.md`. |
