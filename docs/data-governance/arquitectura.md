# Arquitectura · Data Governance

Arquitectura del noveno simulador (`data-governance`, Fase 10). Describe lo que hay en el código tras los Incrementos B a D y E1. La especificación normativa es [especificacion.md](especificacion.md); las limitaciones, [limitaciones.md](limitaciones.md); las pruebas, [pruebas.md](pruebas.md). Las políticas, los usuarios y los datos son ficticios y sintéticos: el simulador no es una plataforma de cumplimiento, no certifica nada y no ofrece seguridad real.

Rutas relativas a `src/simulations/data-governance/` salvo que se indique otra cosa.

## 1. Idea central

La gobernanza se modela como una **cadena verificable**: responsabilidad → política → decisión → obligación aplicada → evidencia. Un motor determinista ejecuta una lista de eventos (`runScenario`) y entrega una **ejecución congelada**. Todo lo que muestra la interfaz es una proyección de esa ejecución y nada se recalcula en las vistas (I16).

## 2. Capas

| Capa | Carpeta | Responsabilidad | Depende de |
|---|---|---|---|
| Contratos | `domain/contract.ts`, `types.ts`, `ids.ts`, `limits.ts` | Vocabulario cerrado (clasificaciones, roles, atributos, finalidades, operaciones, razones, incidentes), tipos y cotas | nada |
| Datos | `domain/data/` (`scenario`, `policies`, `matrix`) | Escenario canónico (datos sintéticos fijos), políticas v1 y v2 y la matriz normativa de 32 casos | contratos |
| Utilidades | `domain/util/` (`canonical`, `freeze`, `hash`) | Serialización canónica, congelado profundo y huellas (`hash53`, no criptográfico) | nada |
| PDP | `domain/policy/` | Punto de decisión: `decide` es pura, no lee filas y no lanza | contratos, datos |
| PEP y consultas | `domain/enforce/`, `domain/query/` | Punto de aplicación: obligaciones antes de entregar, relaciones, poblaciones y diferenciación | contratos |
| Estado de dominio | `lifecycle`, `grants`, `exceptions`, `impact`, `metrics`, `dataContract`, `qualityGate` | Ciclo de vida, autorizaciones, excepciones, impacto, métricas, contrato de datos y puerta de calidad. No deciden permisos: reciben lo que el PDP resolvió | tipos, datos y utilidades |
| Auditoría | `domain/audit.ts` | Registros encadenados y conciliación | utilidades |
| Incidentes | `domain/incidents.ts` | Diez incidentes con activación, detector y recuperación | contratos |
| Motor | `domain/engine.ts`, `domain/run.ts` | Pliega los eventos y congela la ejecución (`runScenario`) | todo lo anterior |
| Oráculo | `domain/reference.ts` | Segunda implementación independiente de la decisión y la entrega | solo tipos |
| Estado de interfaz | `state/` | Guiones por capítulo, almacén, modelos puros de cada vista y laboratorio | dominio |
| Contenido | `content/` | Capítulos, variantes, preguntas, guía docente y vistas registradas | estado |
| Componentes | `components/`, `styles/`, `app/` | Vistas React y estilos bajo `.dg` | estado y contenido |
| Glosario | `src/shared/glossary/dg/` | Términos propios, con `modules: ['data-governance']` | nada |

`index.ts` es lo único que el shell importa del módulo: expone `meta` y carga `app/App` y el manifiesto de enlaces de forma diferida. `tests/dg-imports.test.ts` comprueba que ningún archivo importa otro simulador ni la plataforma (salvo `platform/contracts`), que `domain/` es puro (sin React, `Date`, `Math.random` ni `performance`) y que el PDP y el PEP no se importan entre sí.

## 3. PDP: la decisión

`decide(request, context, hooks?)` (`domain/policy/decide.ts`) devuelve una `Decision` con resultado (`PERMIT`, `PERMIT+O` o `DENY`), razones, obligaciones y huellas. Sus piezas, una por archivo:

| Archivo | Papel |
|---|---|
| `validate.ts` | Valida la solicitud; una solicitud inválida es `DENY`, nunca una excepción |
| `target.ts` | Perfil del sujeto y del recurso y qué reglas apuntan a la solicitud |
| `condition.ts` | Evalúa cada condición en **tres valores** (verdadera, falsa, indeterminada) |
| `combine.ts` | La fórmula única `permit ⇔ ¬S ∧ ¬D ∧ (P ∨ E)` (estructurales, denegaciones, permisos, excepciones). La denegación prevalece (*deny-overrides*) y lo no concedido se deniega por defecto |
| `grantStatus.ts`, `exceptionScope.ts` | Autorizaciones vigentes, vencidas o revocadas, y qué excepciones cubren la solicitud y cuáles denegaciones cancelan |
| `exposure.ts` | Vista efectiva por finalidad (D-FINALIDAD) y usos indirectos (D-USO-INDIRECTO) |
| `deletion.ts` | Plan de supresión por unidades (`contacto`, `resto`, `fila`) y conservaciones justificadas |
| `obligations.ts`, `reasons.ts` | Orden canónico de obligaciones y razones; la razón principal es la de mayor nivel |
| `digest.ts` | `policyHashOf` y `contextDigestOf`: lo que la auditoría guarda para reproducir la decisión (I7) |
| `clear.ts` | `clearColumnsFor`: columnas en claro para un sujeto en un instante; se inyecta al PEP |
| `hooks.ts` | Ganchos de **mutación** (`combine: 'permit-overrides'`, `disableDefaultDeny`, `ignoreRevocation`, `indeterminateAsPermit`) que solo usan las pruebas |

La fase `decide` no toca datos. La fase `enforce` puede **degradar** una decisión a `DENY` (`differencing-blocked`, `obligation-unfulfillable`, `obligation-incompatible`); nunca la mejora.

## 4. PEP: aplicar antes de entregar

`enforce` (`domain/enforce/pipeline.ts`) recibe la decisión y las filas, y aplica las obligaciones en un orden fijo (§5.3): cuarentena del titular con supresión pendiente → `row-filter` → `project-only` → `generalize` → `mask` o `pseudonymize` → filtros, uniones, orden y agrupación del usuario **sobre el valor ya protegido** (I19) → agregación → `suppress-small-groups` (k) → diferenciación → `watermark`.

- `mask.ts`, `generalize.ts`, `pseudonym.ts`, `suppress.ts` y `strength.ts` implementan cada transformación y su fuerza relativa.
- `redact.ts` es el único punto por el que sale texto hacia la traza, los mensajes, la auditoría y la exportación: sustituye los literales por su clase (I3, I8).
- `query/` aporta relaciones (`relation.ts`), poblaciones de titulares (`population.ts`) y la detección de pares de consultas que reconstruyen un titular (`differencing.ts`).
- El PEP **no importa** el PDP: `clearColumnsFor` se inyecta (`EnforceDeps`). Lo mismo ocurre entre B1 y B2 en todo el dominio (patrón `rerun` de Data Lineage).
- Ganchos de mutación: `skipObligation`, `sortOriginal` y `leakTrace`.

Un PEP que no consulta al PDP, o que consulta una caché o una copia local desactualizada, deja la política declarada sin efecto. Eso es lo que modelan los incidentes de la §6.

## 5. Motor y ejecución: `runScenario`

`createEngine` (`domain/engine.ts`) es un módulo con estado interno mutable pero cerrado: no comparte nada con el exterior hasta `finish()`. Por cada evento, en orden `(t, seq)`:

1. Versión de política vigente en `t`; si cambió, el historial de diferenciación empieza vacío (A.13).
2. PDP (`decide`) y PEP (`enforce`, con `clearColumnsFor` inyectado).
3. Si hay un incidente de PEP activo, el PEP **sirve** de otra manera (sin PDP, desde caché o con una copia local de excepciones); `decision` sigue siendo la del PDP y lo entregado es lo servido.
4. Auditoría y registro de accesos. Es lo **único** que escribe en la auditoría y siempre con el resultado final, tras `enforce`.
5. Efectos de estado: aprobaciones, supresión por unidades y diferenciación.

`runScenario(input)` (`domain/run.ts`) pliega los eventos con el motor y entrega un `RunResult` congelado (`deepFreeze`) con decisiones, lo entregado (sin `population`, A.14), la auditoría con su verificación, el registro de accesos, la conciliación, el ciclo de vida, el impacto, las métricas, la traza redactada, los hashes de política, los hallazgos de los incidentes y una huella de toda la ejecución. No depende del reloj ni del azar: con la misma entrada da el mismo `hash` (I11).

Tras una supresión, los productos Gold que dependen de la tabla base se recalculan por linaje desde las tablas vigentes (A.17).

## 6. Auditoría, conciliación e incidentes

**Auditoría** (`audit.ts`). Cada registro lleva `prevHash` y `hash = fingerprintOf(prev + canonical(registro))`; alterar uno rompe la cadena (`verifyChain`). Cada PEP numera sus registros con `pepSeq`, así que un registro perdido deja un hueco visible (`pepSeqGaps`). Un registro guarda versión, hash de la política, reglas, excepción y `contextDigest`, y **ningún literal** (I7, I8). Cada solicitud decidida genera exactamente un registro `decision` (I6).

**Conciliación** (`reconcile`). Compara el registro de accesos de cada PEP con la auditoría y distingue `no-decision`, `recomputed-deny` y `delivered-after-deny` (I17).

**Incidentes** (`incidents.ts`). Diez transformaciones **reales** del contexto, del ciclo de vida o del comportamiento de un PEP, cada una con activación, detector puro sobre el `RunResult` y recuperación. Los incidentes 2, 3, 5, 6 y 10 viven en el PEP y los aplica `engine.ts` leyendo las constantes de este módulo. Catálogo y evidencia: [incidentes.md](incidentes.md). `INCIDENT_CATALOG` es la forma que ve la interfaz; `INCIDENTS` añade los detectores. La caché del PEP del incidente 5 tiene un TTL fijo (`INCIDENT_CACHE_TTL = 3`).

## 7. Oráculo independiente

`domain/reference.ts` reimplementa la decisión y la entrega con otro algoritmo (álgebra booleana sobre máscaras de bits para la decisión, función por celda para los datos, poblaciones con `popcount`, agregados recalculados desde las tablas base) y su propio plegador de eventos. Solo tiene `import type` de `types.ts` y `contract.ts`, redeclara el vocabulario como literales (`ORACLE_VOCAB`) y una prueba de deriva lo compara con el contrato (I10). **No cubre los incidentes.** El laboratorio y las pruebas lo usan para contrastar el motor.

## 8. Andamiaje autoregistrado

El Incremento D0 dejó el registro completo para que cuatro agentes trabajaran en archivos disjuntos. Hoy sigue siendo el modo de crecer:

- **Capítulos.** `content/chapters.ts` lista `ch01` a `ch16`; `CHAPTER_MODULES` filtra los `null`, `CHAPTERS` aparece en el selector y `PENDING_CHAPTERS` es el resto. Las preguntas (`QUESTIONS`), la guía docente (`TEACHER_GUIDE`) y las claves de elementos (`ELEMENT_KEYS`) se **derivan** de los módulos. Un `ChapterModule` declara capítulo, guion (`defineScript`), guía, preguntas y claves.
- **Guiones.** `state/script.ts` define y memoiza por referencia la ejecución de cada capítulo; `state/run.ts` la expone como `runFor('chN')`. Los eventos salen siempre de `MATRIX`, nunca se copian.
- **Vistas.** `content/stages.ts` registra las 12 vistas (`STAGE_REGISTRY`) y `components/Stage.tsx` exige un componente por vista (`Record<StageId, …>`): el compilador rechaza una vista sin componente.
- **Glosario.** `src/shared/glossary/dg/chNN.ts` exporta los términos de cada capítulo y `dg/index.ts` los reúne.
- **Enlaces.** `links.ts` deriva el manifiesto de capítulos y variantes del contenido y declara `DG_MODES`; `state/linkBinding.ts` lo conecta al almacén.

## 9. Flujo de datos de la interfaz

```
MATRIX (eventos) ──► defineScript (guion del capítulo) ──► runScript / runFor  ── memoizado, una sola vez ──► RunResult congelado
                                                                                                                │
                              engineModel(run, solicitud) · state/models/<vista>.ts  (proyecciones puras, sin React) ◄┘
                                                                                                                │
        store (capítulo, variante, vista, paso) + playback (6 fases) ──► buildView ──► componentes de `components/views/`
                                                                                                                │
                              candado: concealedKeys(capítulo, locked) ──► <Masked /> en lo que revela la respuesta
```

1. **Ejecución.** Cada capítulo ejecuta su guion una sola vez; la misma referencia congelada llega a todas las vistas (I16).
2. **Modelo.** `engineModel` (`state/model.ts`) y los modelos de `state/models/` copian lo que produjo el motor y solo le dan forma de lectura. Nunca contienen `evidence.population` ni valores originales de columnas protegidas (I3).
3. **Reproducción.** `playback` recorre las seis fases de la cadena (objetivo, condición, combinación, obligaciones, entrega, evidencia). `buildView(capítulo, variante, posición)` es una función pura reutilizada por las pruebas.
4. **Candado de evaluación.** Cada pregunta declara `evidence`, `reveals` y `leaks`. Con el candado, `concealedKeys` oculta lo que revela la respuesta (resultado, razones y obligaciones de las solicitudes preguntadas) y la solicitud, la política y los datos siguen visibles. Es un control de aula, no de seguridad.
5. **Laboratorio (capítulo 16).** `state/lab.ts` genera un mundo sintético determinista por semilla (`labWorld`, `labEvents`), ejecuta el motor y el oráculo (`runLab`) y compara (`contrastRuns`). El estimador de costo (`estimateCost`) avisa o rechaza **antes** de ejecutar y la capacidad que ofrece el formulario (`LAB_UI_CAPACITY`) es la que midió `bench-dg-ui` (§18; véase [limitaciones.md](limitaciones.md)). `state/labActivities.ts` implementa las cinco actividades por rol y `state/labStore.ts` guarda las respuestas del estudiante, que no son resultados del motor.
6. **Modos y enlaces.** `presentation`, `exploration` y `evaluation`; el laboratorio es el capítulo 16, no un modo. Los enlaces profundos leen y escriben el almacén solo con sus acciones públicas.
7. **Gancho de benchmark.** `window.__dvl_dg` (`{ store, playback, modes }`) existe solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; el build publicado no lo contiene (`pages:check` lo verifica).

## 10. Publicación

El módulo figura como `available` en `src/platform/catalog.ts` con 16 capítulos y tres modos. `scripts/build-catalog.mjs` publica el catálogo con `schemaVersion` 1 sin cambiar el contrato; `e2e-pages/pages.spec.ts` ya no enumera identificadores de simulador y deriva lo que comprueba de lo publicado (véase [../github-pages.md](../github-pages.md)). La publicación efectiva en GitHub Pages la decide el propietario del repositorio; este incremento no empuja ni modifica la configuración de GitHub.
