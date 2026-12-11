# Pruebas · Data Governance

Cómo se prueba el noveno simulador. El contrato normativo está en [especificacion.md](especificacion.md) §8 (invariantes) y §19–20 (pruebas y aceptación). Los niveles de regresión de toda la plataforma están en [../pruebas.md](../pruebas.md). Las cifras de una ejecución concreta (conteos de Vitest y Playwright) se registran en la [bitácora](bitacora.md), no aquí, para que este documento no envejezca con cada ejecución.

## 1. Niveles de prueba

| Nivel | Qué comprueba | Dónde |
|---|---|---|
| Unitarias por capa | PDP, PEP y consultas, ciclo de vida, autorizaciones, excepciones, auditoría, impacto, métricas e incidentes, cada uno aislado | `tests/dg-b1-units.test.ts`, `tests/dg-b2-units.test.ts`, `tests/dg-b4-lifecycle.test.ts`, `tests/dg-b4-grants.test.ts`, `tests/dg-b4-exceptions.test.ts`, `tests/dg-b5-audit.test.ts`, `tests/dg-b5-metrics.test.ts`, `tests/dg-b5-incidents.test.ts` |
| Datos y contrato | Los datos sintéticos, la política y la matriz coinciden con la especificación; el vocabulario del oráculo no deriva del contrato | `tests/dg-b0-data.test.ts`, `tests/dg-b3-drift.test.ts` |
| Matriz de tres vías | Matriz ↔ motor ↔ oráculo (§2) | `tests/dg-b1-matrix.test.ts`, `tests/dg-b2-matrix.test.ts`, `tests/dg-b3-matrix.test.ts`, `tests/dg-bint-matrix.test.ts` |
| Diferencial | Motor y oráculo sobre políticas y solicitudes **generadas** (200 semillas), con vocabulario reducido y enumeración completa para ejercitar la denegación indeterminada | `tests/dg-bint-matrix.test.ts`, `tests/dg-b3-matrix.test.ts` |
| Propiedades | I1 a I4, I9, I14 e I19 sobre entradas generadas con semilla (`createRng`) | `tests/dg-b1-props.test.ts`, `tests/dg-b2-properties.test.ts`, `tests/dg-b3-properties.test.ts`, `tests/dg-b4-properties.test.ts` |
| Metamórficas | Añadir una denegación nunca convierte DENY en PERMIT; el orden de las reglas no cambia el resultado; renombrar titulares no cambia las cifras; los usos sobre una columna protegida dan lo mismo con originales distintos y misma representación protegida (I19) | `tests/dg-b3-properties.test.ts`, `tests/dg-b2-properties.test.ts` |
| Mutación | Los ganchos de defecto del motor y del PEP deben ser detectados (§3) | `tests/dg-b1-matrix.test.ts`, `tests/dg-b2-mutants.test.ts`, `tests/dg-bint-mutants.test.ts` |
| Fugas | Los patrones de A.7 no aparecen fuera del comparador ni bajo el candado | `tests/dg-b2-properties.test.ts`, `tests/dg-c-view.test.ts`, `tests/dg-d1-chapters.test.ts`, `tests/dg-d2-content.test.ts`, `tests/dg-d3-content.test.ts` |
| Huellas y equivalencia | La ejecución completa de cada guion, caso y lote del laboratorio tiene un hash fijo (§4) | `tests/dg-e-fingerprints.test.ts`, `tests/dg-e-perf-equivalence.test.ts` |
| Contenido | Capítulos, variantes, preguntas, glosario, vistas, laboratorio y actividades | `tests/dg-d0-scaffold.test.ts`, `tests/dg-d1-chapters.test.ts`, `tests/dg-d1-models.test.ts`, `tests/dg-d2-content.test.ts`, `tests/dg-d2-views.test.ts`, `tests/dg-d3-content.test.ts`, `tests/dg-d4-chapter.test.ts`, `tests/dg-d4-lab.test.ts` |
| Importaciones | Aislamiento de módulos, pureza del dominio, oráculo independiente | `tests/dg-imports.test.ts` |
| Documentación | Los documentos generados están al día; sin afirmaciones prohibidas; referencias normativas coherentes con §21 | `tests/dg-docs.test.ts` |
| E2E | axe sin infracciones A/AA (con `settleAnimations`), maquetación a 1280×720 y 1920×1080, teclado y enlaces profundos, en Chromium y WebKit | `e2e/dg.spec.ts`, `e2e/dg-d1.spec.ts`, `e2e/dg-d2.spec.ts`, `e2e/dg-d3.spec.ts`, `e2e/dg-d4.spec.ts` |
| Publicación | Build de producción bajo `/Data_Visual_Lab/` con la CSP de producción | `e2e-pages/pages.spec.ts`, `scripts/pages-check.mjs` |
| Rendimiento | Motor en Node e interfaz en producción (Chromium y WebKit), sin aciertos de caché y con semilla nueva en cada repetición | `bench/dg-engine.bench.ts`, `scripts/bench-dg-ui.mjs` |

Los archivos `tests/dg-*.ts` que no terminan en `.test.ts` (`dg-b1-fold.ts`, `dg-b2-support.ts`, `dg-b5-support.ts`, `dg-bint-support.ts`, `dg-c-render.ts`) son apoyo compartido. El grupo `dg` de `scripts/regresion.mjs` los asigna por prefijo, así que toda prueba nueva con ese prefijo entra sola en los niveles N3 a N5.

## 2. Matriz tripartita

La matriz normativa (`domain/data/matrix.ts`) es la fuente de verdad (A.13). Cada caso corre en su propia configuración y declara expectativas de seis tipos: `decision`, `reconstruction`, `impact`, `no-leak`, `policy-hash-stable` y `lifecycle`. La prueba tripartita (`tests/dg-bint-matrix.test.ts`) exige dos cosas:

1. El **motor** (`runScenario`) cumple todas las expectativas de la matriz: decisión, reconstrucción, impacto, ciclo de vida, ausencia de fugas y estabilidad del hash de política.
2. Motor y **oráculo** coinciden entre sí en cada solicitud: resultado, razón principal, conjunto de razones, filas entregadas, columnas, grupos suprimidos, población, columnas eliminadas y unidades.

Las discrepancias que aparecieron al integrar se resolvieron en el Apéndice A (A.14 a A.17). `tests/dg-b3-matrix.test.ts` conserva el mecanismo `DISAGREEMENTS` (una fila que el oráculo, fiel al texto normativo, no reproduce se marca con `it.fails` y la sección citada); hoy está vacío porque todas las discrepancias se resolvieron.

<!-- generado:matriz:inicio -->
Zona generada desde `domain/data/matrix.ts` (`MATRIX`); no la edite a mano: regénerelo con `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts`.

Total: 32 casos.

| caso | escenario | título | política | eventos | expectativas |
|---|---:|---|---|---:|---|
| M01 | 1 | Ventas agregadas para análisis comercial | v1 | 1 | decision×1 |
| M02 | 1 | La misma consulta con otra finalidad | v1 | 1 | decision×1 |
| M03 | 2 | Correos que la finalidad no necesita | v1 | 1 | decision×1 |
| M04 | 2 | Filas de clientes sin regla que las permita | v1 | 1 | decision×1 |
| M05 | 3 | El auditor ve registros enmascarados | v1 | 1 | decision×1, no-leak×1 |
| M06 | 3 | El auditor intenta exportar | v1 | 2 | decision×1 |
| M07 | 4 | El ingeniero lee Bronze sin autorización | v1 | 1 | decision×1 |
| M08 | 4 | Autoaprobación | v1 | 1 | decision×1 |
| M09 | 4 | El Owner aprueba un acceso temporal | v1 | 2 | decision×2 |
| M10 | 5 | Acceso vencido | v1 | 2 | decision×1 |
| M11 | 5 | Acceso revocado | v1 | 4 | decision×2 |
| M12 | 6 | Publicar correos en Gold | v1 | 1 | decision×1 |
| M12b | 6 | Excepción sobre una prohibición estructural | v1 | 1 | decision×1 |
| M13 | 7 | Excepción con alcance y vigencia | v1 | 4 | decision×4, policy-hash-stable×1 |
| M14 | 8 | Supresión frenada por una conservación justificada | v1 | 3 | decision×1, lifecycle×1 |
| M15 | 9 | Cambio de política e impacto | v1→v2 | 1 | impact×1 |
| M16 | 10 | Filtrar por documento | v1 | 1 | decision×1, no-leak×1 |
| M17a | 10 | Unir por documento | v1 | 1 | decision×1 |
| M17b | 10 | Unir por la clave interna y agrupar por ciudad | v1 | 1 | decision×1 |
| M18 | 10 | Ordenar por correo con una excepción vigente | v1 | 2 | decision×1 |
| M19 | 10 | Restar dos totales permitidos | v1→v2 | 4 | decision×4, reconstruction×1 |
| M19c | 10 | Bogotá frente a Bogotá sin personas | v1→v2 | 4 | decision×4, reconstruction×1 |
| M20 | 10 | Trazas y exportación sin valores originales | v1 | 2 | decision×1, no-leak×1 |
| M21 | 6 | Atributo ausente | v1 | 1 | decision×1 |
| M22 | 3 | Catálogo de clientes para el analista | v1 | 1 | decision×1 |
| M22b | 3 | Catálogo de clientes para el científico | v1 | 1 | decision×1 |
| M23 | 3 | Catálogo de Gold | v1 | 1 | decision×1 |
| M24 | 3 | Pedir todo y recibir lo necesario | v1 | 1 | decision×1 |
| M25 | 10 | Ordenar por una columna enmascarada | v1 | 1 | decision×1 |
| M26 | 6 | Permisos excesivos (incidente 1) | v1 | 3 | decision×2 |
| M27 | 4 | Aprueba quien no es el Owner | v1 | 1 | decision×1 |
| M28 | 6 | Puerta de calidad antes de Gold | v1 | 4 | decision×2 |
<!-- generado:matriz:fin -->

## 3. Mutantes

Un mutante es un gancho que introduce un defecto conocido. Cada uno debe ser detectado por al menos una prueba y, salvo una excepción documentada, por la matriz.

| Mutante | Gancho | Lo detecta |
|---|---|---|
| `permit-overrides` | `EngineHooks.combine` | Matriz (`dg-b1-matrix`) y tripartita (`dg-bint-mutants`) |
| `disableDefaultDeny` | `EngineHooks.disableDefaultDeny` | Matriz y tripartita |
| `ignoreRevocation` | `EngineHooks.ignoreRevocation` | Matriz y tripartita |
| `indeterminateAsPermit` | `EngineHooks.indeterminateAsPermit` | Tripartita |
| `skipObligation` (`mask`, `pseudonymize`, `suppress-small-groups`, `project-only` y cada tipo del vocabulario) | `EnforceHooks.skipObligation` | `dg-b2-mutants` (una prueba por tipo) y tripartita |
| `leakTrace` | `EnforceHooks.leakTrace` | `dg-b2-mutants` (I8) y tripartita |
| `sortOriginal` | `EnforceHooks.sortOriginal` | **Solo** la prueba metamórfica I19 de `dg-b2-mutants` |

**`sortOriginal` sobrevive a la matriz tripartita** (A.15). M25 ordena por correo enmascarado, pero el orden original del correo coincide con el orden estable de las filas empatadas, y ordenar por una columna seudonimizada no es comparable con el oráculo (los hashes difieren). `tests/dg-bint-mutants.test.ts` fija esa supervivencia para que, si alguien amplía la matriz, se retire; hay un `it.todo` para añadir un caso que lo mate. Es un riesgo aceptado: la defensa real es I19.

## 4. Huellas de ejecución

`tests/dg-e-fingerprints.test.ts` fija el hash exacto de `runScenario` para cada guion de capítulo, para `SCENARIO_EVENTS`, para cada caso de la matriz y para varios lotes del laboratorio (con y sin diferenciación, con 24 y 50 reglas y otras semillas). Es la red de seguridad de las optimizaciones de rendimiento (A.17): ninguna puede cambiar el comportamiento observable. `tests/dg-e-perf-equivalence.test.ts` compara cada optimización con la implementación directa que reemplazó, sobre entradas aleatorias deterministas, para localizar dónde se rompería una equivalencia.

Si una huella cambia, hay un defecto o una resolución nueva de la especificación; en ese caso se documenta en el Apéndice A y se actualiza la huella a propósito (`DG_PRINT_FINGERPRINTS=1 npx vitest run tests/dg-e-fingerprints.test.ts` imprime el objeto).

## 5. Invariantes y su prueba

Los 19 invariantes de §8, cada uno con la prueba que lo ejercita.

| Id | Invariante (resumen) | Prueba |
|---|---|---|
| I1 | Sin permiso aplicable ni excepción que cubra, DENY | `tests/dg-b1-props.test.ts`, `tests/dg-b3-properties.test.ts`, `tests/dg-bint-matrix.test.ts` |
| I2 | Ni autorización ni excepción permiten lo que está fuera de su alcance | `tests/dg-b1-props.test.ts`, `tests/dg-b3-properties.test.ts` |
| I3 | Las obligaciones se aplican antes de entregar; ningún valor protegido sale por resultado, traza, mensajes ni exportación | `tests/dg-b2-properties.test.ts`, `tests/dg-b2-mutants.test.ts`, `tests/dg-b3-properties.test.ts`, `tests/dg-c-view.test.ts` |
| I4 | Con una autorización revocada o vencida, el PDP deniega con ella | `tests/dg-b4-grants.test.ts`, `tests/dg-b1-props.test.ts`, `tests/dg-b3-properties.test.ts` |
| I5 | Una excepción no modifica la política: el hash de la versión no cambia | `tests/dg-b4-exceptions.test.ts`, `tests/dg-b1-props.test.ts`, `tests/dg-bint-matrix.test.ts` |
| I6 | Cada solicitud decidida genera exactamente un registro `decision`; el ciclo de vida genera `lifecycle` | `tests/dg-b5-audit.test.ts`, `tests/dg-bint-matrix.test.ts` |
| I7 | La auditoría conserva versión, hash, reglas, excepción y `contextDigest`; reevaluar reproduce la decisión | `tests/dg-b5-audit.test.ts`, `tests/dg-d3-content.test.ts` |
| I8 | Los valores restringidos no salen por filtro, unión, orden, agrupación, traza, mensajes, metadatos, auditoría ni exportación | `tests/dg-b2-properties.test.ts`, `tests/dg-b2-mutants.test.ts`, `tests/dg-b5-audit.test.ts`, `tests/dg-d3-content.test.ts` |
| I9 | Sin incidentes, nada está suprimido y conservado a la vez; con el incidente 8, el detector informa la contradicción | `tests/dg-b4-properties.test.ts`, `tests/dg-b4-lifecycle.test.ts`, `tests/dg-b5-incidents.test.ts` |
| I10 | El oráculo solo importa tipos y coincide con el motor en la matriz y en lo generado | `tests/dg-imports.test.ts`, `tests/dg-b3-drift.test.ts`, `tests/dg-bint-matrix.test.ts` |
| I11 | Misma configuración y semilla, misma ejecución (mismo hash) | `tests/dg-e-fingerprints.test.ts`, `tests/dg-b5-audit.test.ts`, `tests/dg-imports.test.ts` |
| I12 | Nadie aprueba lo propio; el aprobador es el Owner del activo | `tests/dg-b1-props.test.ts`, `tests/dg-b4-grants.test.ts` |
| I13 | Las prohibiciones estructurales no son exceptuables | `tests/dg-b1-props.test.ts`, `tests/dg-b1-units.test.ts`, `tests/dg-d4-lab.test.ts` |
| I14 | Ningún grupo entregado tiene menos de k titulares distintos | `tests/dg-b2-properties.test.ts`, `tests/dg-b3-properties.test.ts`, `tests/dg-b2-matrix.test.ts` |
| I15 | Sin la clave, el seudónimo con clave no se revierte; sin clave, sí, y no se presenta como anonimización | `tests/dg-b2-properties.test.ts`, `tests/dg-b3-properties.test.ts` |
| I16 | Las métricas y animaciones se derivan de la ejecución (una ejecución por guion) | `tests/dg-d1-chapters.test.ts`, `tests/dg-d4-chapter.test.ts`, `tests/dg-c-view.test.ts`, `tests/dg-d2-views.test.ts` |
| I17 | La conciliación detecta todo acceso de un PEP sin decisión o con una decisión que, recalculada, es DENY | `tests/dg-b5-audit.test.ts`, `tests/dg-b5-incidents.test.ts` |
| I18 | Cambiar la versión de la política no altera decisiones pasadas | `tests/dg-b3-properties.test.ts`, `tests/dg-b5-metrics.test.ts`, `tests/dg-b5-audit.test.ts` |
| I19 | Los usos de una columna protegida se evalúan sobre el valor protegido (propiedad metamórfica) | `tests/dg-b2-properties.test.ts`, `tests/dg-b2-mutants.test.ts`, `tests/dg-b3-properties.test.ts`, `tests/dg-bint-mutants.test.ts` |

`tests/dg-docs.test.ts` comprueba que cada fila I1 a I19 exista y que todo archivo que este documento cita exista.

## 6. Cómo ejecutarlas

```bash
npx tsc --noEmit -p .
npx vitest run tests/dg-                                   # pruebas del simulador
UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts      # regenera los documentos generados (nunca en CI)
npx playwright test e2e/dg --project=chromium              # E2E del simulador
node scripts/regresion.mjs n3 --modules data-governance    # nivel N3 (también acepta el alias dg)
npm run build && npm run pages:check && npm run e2e:pages  # publicación bajo /Data_Visual_Lab/
npm run bench:dg-ui                                        # interfaz en producción, Chromium y WebKit
npm run bench -- bench/dg-engine.bench.ts                  # motor en Node
```

No se ejecutan dos niveles a la vez ni con otras cargas en paralelo: los tiempos de los benchmarks varían mucho con la carga del equipo.
