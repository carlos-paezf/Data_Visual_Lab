# Bitácora — Fase 8 (gate CDC + Data Warehouse vs. Data Lake vs. Lakehouse)

Estado recuperable de la fase. Modelos registrados según lo **solicitado** al lanzar cada agente (el entorno no
confirma el modelo efectivo; ver `docs/metodologia-agentes.md`).

## Contexto inicial (2026-12-09)

- Rama `main`, HEAD `1a72bd7` = `origin/main` (push autorizado y realizado al cierre de la Fase 7). Árbol limpio.
- Sin commits posteriores en el remoto. Un único worktree antes de la fase.
- Identificador reservado en el catálogo: `warehouse-lake-lakehouse` (`src/platform/catalog.ts`, entrada `planned`).

## Gate F8 — reparto

| Punto | Responsable (modelo solicitado) | Archivos propiedad temporal | Estado |
|---|---|---|---|
| F8-G01 regresión estable | Opus (ejecución) | worktree `../dvl-reg-g01` en `1a72bd7`, `node_modules` enlazado (junction), config no versionada `playwright.reg.config.ts` (Chromium + WebKit, puerto 5173 porque `e2e/app.spec.ts` lo fija) | en curso |
| F8-G02/G07 inventario documental | Haiku | solo lectura | en curso |
| F8-G03 integridad numérica | Sonnet | `src/shared/numeric/`, CDC `script.ts`, `config.ts`, `util.ts`, `reconcile.ts`, `metrics.ts`, `state.ts`, prueba nueva | en curso |
| F8-G04 configuraciones extremas | Sonnet | CDC `run.ts`, `lab.ts`, `l5-lab.ts`, `views/l5/*`, prueba nueva | en curso |
| F8-G06 oráculo | Sonnet | CDC `reference.ts`, prueba nueva | en curso |
| F8-G05 verificación R3-03 | Sonnet (revisor independiente) | solo lectura | tras G01 (comparte el puerto 5173) |
| F8-G08 catálogo de incidentes | Sonnet | `tests/cdc-docs*`, `docs/change-data-capture/incidentes.md` | tras G02 |

## Política numérica (Opus, F8-G03)

Decisión: no se migra a BigInt. Todos los valores numéricos del dominio son `number` acotados para que ninguna
operación admitida pueda superar `Number.MAX_SAFE_INTEGER` (2^53−1).

1. **Importes (COP):** enteros seguros con |v| ≤ 10^11. Cota de agregación: ≤ 20 000 filas vigentes
   (10 000 iniciales + 10 000 sentencias) × 10^11 = 2·10^15; una diferencia entre dos totales ≤ 4·10^15 < 2^53.
2. **Instantes, posiciones, secuencias, versiones, conteos y parámetros enteros:** enteros seguros no negativos con
   cota propia del dominio (documentada junto a la constante).
3. **Rechazo explícito:** `NaN`, `±Infinity`, enteros no seguros, fracciones donde se exige entero y valores fuera de
   cota se rechazan con motivo en la validación (guion) o se normalizan con ajuste registrado (configuración); nunca
   se aceptan en silencio.
4. **Aritmética comprobada:** las sumas de agregados usan una suma comprobada que devuelve `null` con motivo si el
   resultado no es entero seguro (defensa en profundidad; inalcanzable con las cotas). «No disponible» nunca es 0.
5. **Evidencia independiente:** las pruebas contrastan los totales del motor y del oráculo con una suma en `BigInt`
   calculada en la propia prueba, para que motor y oráculo no coincidan por compartir un error de precisión.
6. Utilidades genéricas en `src/shared/numeric/` (segundo consumidor real: el simulador Warehouse/Lake/Lakehouse).
   Las cotas propias de cada dominio se quedan en su módulo.

## Incremento A — especificación

- `docs/metodologia-agentes.md`: añadida la regla de congelación de la revisión (Opus).
- `docs/warehouse-lake-lakehouse/especificacion.md`: borrador normativo (Opus): perfiles, escenarios S0/S1/S2 con
  cifras fijadas antes de implementar, formato de tabla educativo, contratos K1–K6, invariantes I1–I22.
- Coplanificación: revisión de viabilidad y plan de archivos por Sonnet (solicitado), solo lectura.
- Coplanificación recibida (Sonnet): cifras de D.1–D.3 verificadas a mano sin errores; 17 observaciones. Opus las
  resolvió en el Apéndice A de la especificación (A1–A16); corrigió además las cifras de la variante S2-stale.
- `domain/contract.ts` v1 escrito por Opus (tipos propuestos por Sonnet). `src/shared/numeric` + `checkedMul` (Opus).

## Incremento B — en curso

| Línea | Responsable (modelo solicitado) | Archivos |
|---|---|---|
| B1 escenario, formatos, almacén, catálogo, consultas, oráculo | Sonnet | `domain/**` salvo `contract.ts` y `table/**`; `tests/wll-b1-*`, `tests/wll-helpers.ts` |
| B2 formato de tabla, transacciones, versiones, retención, compactación, esquemas, Warehouse, Lake no atómico | Sonnet | `domain/table/**`; `tests/wll-b2-*` |
| B3 integrador (run/steps, incidentes, cómputo, costos, gobernanza, laboratorio) | pendiente | tras B1-α y B2-α |

## Gate F8 — resultados parciales

- **G03** (Sonnet): cotas numéricas en CDC (`domain/util.ts`), validación en guion y configuración, suma comprobada
  en reconciliación y métricas (`null`/no evaluable con motivo); `src/shared/numeric`; 24 pruebas, contraste BigInt.
- **G06** (Sonnet): oráculo de CDC con registro temporal por clave y aplicación atómica; 10 000 ops: 918 → 10,5 ms
  (perfil 50 iniciales), 2 103 → 39 ms (perfil de la UI); fuzz diferencial de 3 400 guiones contra la implementación
  anterior; total del oráculo con suma comprobada (`total: number | null` + `totalReason`).
- **G02/G07/G08** (Sonnet, tras inventario de Haiku): 13 discrepancias documentales corregidas; observaciones de
  `limitaciones.md` etiquetadas; README y documentos generales con estado vigente vs. histórico; tabla de
  `incidentes.md` generada desde `domain/incidents.ts` ejecutando el motor (`tests/cdc-incidents-docs.test.ts`).
- **Hallazgo nuevo G08-01 (media, producto):** incidente 20, `target.inconsistent` publicado al revés (false tras el
  fallo, true tras recargar bien). Causa raíz (Opus): el indicador se fijaba después de emitir `snapshot.fail` y viajaba
  en el parche de la operación siguiente. Corrección (Opus, excepción por ser de una línea en un archivo sin
  propietario activo): se publica en `snapshot.fail` y se limpia en `snapshot.end` tras recarga completa. Regresión
  añadida.

## Incremento B — resultados

- **B1** (Sonnet): 88 pruebas; cifras normativas S0/S1/S2 y Apéndice A1 exactas; fuzz de 630 consultas × 3 perfiles
  (5 670 comparaciones con el oráculo, 0 divergencias); mutación `skipStatsVersionCheck` detectada.
- **B2** (Sonnet): 158 pruebas; S0/S1 en CoW, MoR posición y MoR igualdad; concurrencia (A5), retención, compactación,
  esquemas, Warehouse gestionado, Lake no atómico; mutaciones `publishBeforeCas` y `deleteReferencedOnExpire`
  detectadas; fuzz de retención (I8).
- **Contrato v2** (Opus, aditivo): `DataFile.role`, campos opcionales de `WriteRequest`, `committed.orphans`,
  semántica de `ConflictPolicy`.
- Lanzadas **B3a** (integración B1×B2, prueba de contrato, reproducción `stateAt`) y **B3b** (clasificación,
  gobernanza, cómputo, costos, cargas, incidentes, laboratorio, métricas), Sonnet, archivos disjuntos.
- **B3a** (Sonnet): `domain/run.ts`, `replay.ts`, `steps.ts`, `integration/scenarios-run.ts` (los escenarios combinan
  B1 y B2 y viven fuera de `domain/`); `tests/wll-contract.test.ts` (49: S2 por B1 y por B2 equivalentes; S0/S1 en
  los tres perfiles = oráculo; Lake intermedio de E4 `divergent` 250000) y reproducción (67: I18, I19, I20, I22).
- **B3b** (Sonnet): `classification.ts` (fuente única), `governance.ts`, `compute.ts`, `cost.ts`, `workloads.ts`
  (ganadores emergen de la fórmula: W-BI Warehouse, W-ARCH Lake, W-MIX Lakehouse, W-HYB híbrida, W-NONE ninguno),
  `incidents.ts` (18 incidentes ejecutados; 10 y 15 `external-recovery-required`, 14 `unavailable`), `lab.ts`
  (propuesta: oficial 5000, experimental 10000; aviso 1 s, rechazo 3 s estimados), `metrics.ts` (33 métricas).
- Decisión de Opus: la prohibición de importar `table/` se limita al núcleo de B1 (consultas, almacén, reglas,
  escenario, catálogo, numérico, oráculo); los archivos de integración pueden usar B1 y B2.
- Clase raíz CSS del módulo: `.wll` (declarada en `tests/extensibility.test.ts`).
- Gate F8 cerrado en `786950b`. 420 pruebas `tests/wll*` (con `--testTimeout=60000`; 2 tiempos agotados bajo carga con
  el valor por defecto).

## Incremento C — primera experiencia vertical (capítulos 1 y 9)

- Sonnet: módulo completo (app, state, content, components, `.wll`), catálogo `available`, glosario (+12 términos),
  candado con `presentStep` único, gancho `__dvl_wll` solo en DEV/bench, layout con mínimo de vista
  `clamp(220px, 34vh, 440px)` desde el inicio.
- Verificación: `tsc` limpio; Vitest 2308/2308 (87 archivos, `--testTimeout=120000`); Playwright `wll`, `library`,
  `app` 116/116 en Chromium + WebKit (axe en 4 modos, geometría en 5 resoluciones, I22 en la UI, fugas del candado);
  `dist/` sin `__dvl_wll`. Revisión visual de Opus de las capturas 1280×720 (caps. 1 y 9): sin superposiciones.
- Carencias de dominio detectadas (se resuelven en D): `ExecTrace` sin decisión por archivo; `Run` sin instantánea de
  métricas (se calculan en la capa de interfaz).
- Decisión de Sonnet mantenida: elegir «S2-stale» desde el Lake cambia a Lakehouse (las estadísticas viven en los
  metadatos de tabla); en q9-1 solo «408» es fuga declarada (816 son los bytes almacenados, visibles por diseño).

## Incremento D — capítulos 2–8 y generalización

- Sonnet (más dos subagentes propios): registro de experiencias (`state/experiences.ts`: comparator/query/run),
  registro de vistas (`content/stages.ts` → `StageId` derivado; `STAGE_COMPONENTS` exhaustivo), constructores de
  escenarios en `integration/` (`buildAnyScenario`, `EXTENSION_BUILDERS`, ids `D<n>-…`/`E<n>-…`), todo con el motor real.
- Dominio: `ExecTrace.files[]` aditivo (decisión por archivo y mecanismo); sumas por archivo = contadores (101 pruebas).
- Vistas: Storage Explorer, File Format Explorer, Parquet Inspector, Metadata Explorer.
- Verificación del agente: tsc limpio, Vitest 2534/2534, Playwright `wll*` + `library` 288/288 (Chromium + WebKit),
  build sin `__dvl_wll`.
- Opus — prueba intermitente `wll-b3b-lab` «estimador vs. medición»: causa investigada = medición por tiempo de pared
  con la CPU compartida (subestimación aparente) y factor 1,8 del Warehouse con varios escritores calibrado con ese
  tiempo inflado (sobreestimación ×6,2 en CPU). Corrección: la prueba mide tiempo de CPU del proceso y se retira el
  factor (estimador `domain/lab.ts`). Sin relajar los márgenes ×2,5/×6. Dos ejecuciones bajo carga: 241/241.
- Opus — revisión visual de capturas 1280×720 de los caps. 3, 4 y 5 (el agente revisó 2, 6, 7 y 8). Hallazgos para E:
  (a) cap. 3 Warehouse: el texto dice que los segmentos no se exponen como archivos, pero las métricas los rotulan
  «Archivos físicos/activos»; (b) Metadata Explorer: la columna «Identificador de campo» es muy ancha y los ids quedan
  alineados a la derecha bajo «Nombre».

## Incremento E — capítulos 10–16 (16 capítulos, 12 vistas)

- Sonnet: caps. 10 Transacciones, 11 Concurrencia, 12 Versionado y time travel, 13 Escrituras y compactación,
  14 Rendimiento y costos, 15 Gobernanza y decisión, 16 Laboratorio (con los 18 incidentes); vistas Transaction
  Viewer, Snapshot Explorer, Compaction Viewer, Workload & Cost Comparator, Governance Inspector; `PENDING_CHAPTERS`
  vacío. Documentos generados y sincronizados (`tests/wll-docs.test.ts`, `UPDATE_WLL_DOCS=1`): `incidentes.md`,
  `metricas.md`, `guia-docente.md`, `banco-preguntas.md`. Correcciones de los hallazgos (a) y (b) de D verificadas.
- Verificación del agente: tsc limpio; Vitest 2712/2712; Playwright `wll*` + `library` 576/576; build sin `__dvl_wll`.
  Opus repitió tsc y `tests/wll*` + plataforma: 892/892.
- Opus — revisión visual (caps. 11 y 16 a 1280×720), para R3: el paso «Calcular el costo ilustrativo» del cap. 16
  muestra entrada y resultado como claves internas y JSON crudo (`computeUnits`, `totalCostMilli`, `lines: [...]`);
  en el cap. 11 la celda «Resultado» del escritor A queda cortada («publicó la»). El panel de métricas del cap. 14
  muestra casi todo «no disponible».

## Incidente de entorno (F8-G, revisión): borrado parcial de node_modules

- Causa raíz (Opus): un agente creó en el scratchpad una copia del repositorio (`dvl-r2-base`) con `node_modules` como
  junction al del proyecto; al fallar `git worktree remove` sobre esa copia, el borrado recursivo siguió el junction y
  eliminó buena parte del `node_modules` real (quedaron 40 entradas; faltaban `.bin`, vitest, typescript, Playwright).
- Contención: se retiró el junction con `rmdir` (solo el enlace). Restauración: `npm ci` con autorización explícita del
  usuario (0 vulnerabilidades); antes hubo que detener un servidor `vite` huérfano de una ejecución de Playwright que
  bloqueaba un binario nativo (EPERM).
- Regla añadida: nunca borrar de forma recursiva una carpeta que contenga un junction; primero `rmdir` del enlace.

## Incremento G — revisiones R1–R4 y correcciones

- Revisiones independientes sobre la base congelada 64b14c9 (worktree `dvl-rev-f8`): R1 Ingeniería de datos (Opus),
  R2 Transacciones y gobernanza (Opus), R3 Frontend/pedagogía/accesibilidad/rendimiento (Sonnet), R4 QA adversarial
  (Sonnet). Las cuatro: «apto con condiciones». Ver `hallazgos.md`.
- Correcciones: dominio/gobernanza (R1, R2, R4, R3-07) por un agente Sonnet; interfaz (R3) por otro, con reparto de
  archivos. Cada hallazgo con prueba de regresión (`tests/wll-r1-*`, `wll-r2-*`, `wll-r3-*`, `wll-r4-*`,
  `e2e/wll-r3.spec.ts`); la mayoría falla contra el código anterior (excepciones de fijación declaradas).
- Verificación de Opus: tsc limpio; Vitest 2984/2984 (121 archivos); Playwright `wll`, `wll-d`, `wll-e`, `wll-r3`,
  `library` en Chromium + WebKit: 686/686 (25,1 min).
- Hallazgo de proceso: el patrón `e2e/wll*.spec.ts` lo interpreta Playwright como expresión regular y solo
  seleccionaba `wll.spec.ts`; los conteos E2E previos de D y E con ese patrón no cubrían todos los specs. Desde ahora
  los specs se nombran uno a uno.

## Verificación independiente de los críticos y altos (R5)

- Verificador independiente (Opus, solicitado), sin participación en las correcciones, sobre `348e31a` en
  `dvl-rev-f8` (puerto 5184). Resultado:
  - **R2-02 cerrado:** fuzz propio de 1.500 semillas; el gancho de mutación que reproduce el defecto original lo detecta.
  - **R3-01 cerrado:** 5.520 mediciones de solape en Chromium y WebKit, 0 fallos.
  - **R3-02 cerrado** en las cuatro regiones auditadas.
  - **R2-01 parcial.**
  - Defectos nuevos: N1, N2, N3 (alta), textos internos en la vista principal y métricas «no disponible» ocultas a
    ≤ 800 px de alto. Además, `e2e/wll-r3.spec.ts` medía Presentación con el lateral cerrado.
- Correcciones (Sonnet, solicitado), commit `fbabd9c`, con pruebas `tests/wll-r5-*` y `e2e/wll-r5.spec.ts`:
  - **N3:** el borrado por igualdad registra sus particiones; overwrite contra borrado en la misma partición es conflicto en ambos órdenes y con las tres políticas.
  - **N1:** redacción de los valores de partición restringidos en la traza.
  - **N2:** sin conteos en la traza cuando hay supresión; `decideAccess` es fail-closed. La reconstrucción por agregados queda como limitación declarada.
  - Textos internos y métricas «no disponible».
- Opus revisó el diff e incluyó en el commit las 25 capturas regeneradas por los specs: corresponden al código nuevo,
  así que no se descartaron.

## Regresión, verificación final y benchmarks

- Regresión de los 7 simuladores sobre `348e31a` (worktree `dvl-reg-f8`), ejecutada en paralelo con la verificación
  independiente y con las correcciones R5:
  - `tsc` limpio y Vitest 2.984/2.984.
  - Playwright 4.063 aprobadas, 3 omitidas y 2 fallidas: timeouts de WebKit en `wll-d` (axe) y `wll-e` (cap. 11), por
    carga concurrente (entorno). Repetidas aisladas: 2/2.
  - Ver [regresion.md](regresion.md).
- Verificación de `b53c1f9` sin carga (worktree `dvl-ver-r5`): `tsc` limpio, Vitest 3.069/3.069 con timeouts por
  defecto, specs WLL 684/684.
- Benchmark de interfaz (script `scripts/bench-wll-ui.mjs`, Sonnet). **Excepción de Opus:** la primera pasada medía
  aciertos de la caché del laboratorio (`state/lab.ts`, misma semilla en cada repetición). Opus cambió el script para
  usar una semilla por iteración (commit `69468a2`, 5 líneas) y repitió la medición. Ver [benchmarks.md](benchmarks.md).
- Documentación general (README, `arquitectura`, `benchmarks`, `limitaciones-y-evolucion`, `pruebas`): Sonnet
  (solicitado). Informe final: Opus.
