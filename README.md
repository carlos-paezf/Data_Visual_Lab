# Data Visual Lab

**Aplicación publicada: [carlos-paezf.github.io/Data_Visual_Lab](https://carlos-paezf.github.io/Data_Visual_Lab/)**.
Enlaces directos a simuladores, capítulos, variantes y modos, catálogo público `catalog.json` y procedimiento de
publicación en [docs/github-pages.md](docs/github-pages.md).

Plataforma de simulaciones visuales e interactivas para la asignatura *Adquisición, Gestión y Gobernanza de Datos*
(Especialización en Ciencia de Datos). La pantalla inicial es una **biblioteca de simulaciones**.

| Simulación | Estado |
|---|---|
| Batch vs. Stream Processing (Batch, Microbatch, Streaming, ventanas, garantías de entrega) | **Disponible** |
| ETL vs. ELT (extracción, staging y Raw, calidad, JOIN, carga e idempotencia, linaje, costos, gobernanza, fallos) | **Disponible** |
| Data Quality & Integrity (dimensiones, reglas declarativas, matriz registro × regla, perfilamiento, integridad, índices, causa raíz, remediación, ML, gobernanza, verdad de referencia) | **Disponible** |
| Integración vs. Federación (fuentes heterogéneas, planificador con delegación por capacidades y semántica, joins distribuidos, vigencia, caché y materialización, costos, disponibilidad, seguridad, linaje, arquitecturas híbridas, laboratorio) | **Disponible** |
| Arquitectura Medallion (capas Bronze, Silver y Gold, contratos de datos, Quality Gates, cuarentena, versionado y Time Travel, reproceso y Backfill, idempotencia, linaje entre capas, gobernanza, observabilidad y laboratorio con oráculo independiente) | **Disponible** |
| Carga completa, carga incremental y captura de cambios (Full Load, incremental por cursor, triggers y CDC basado en log; snapshot inicial, eventos, checkpoints, idempotencia, evolución de esquemas, retención, recuperación, reconciliación y laboratorio con oráculo independiente) | **Disponible** |
| Data Warehouse vs. Data Lake vs. Lakehouse (almacenamiento y formatos de archivo, Parquet, metadatos y transacciones de tabla, snapshots y Time Travel, compactación, costo por carga de trabajo, gobernanza, plan de consulta, comparación de arquitecturas y laboratorio con oráculo independiente) | **Disponible** |
| Data Lineage (linaje de tablas, columnas y filas emitido por las operaciones del motor, grafo con estado de confirmación, contribuciones por celda, explorador de columnas, línea de tiempo de ejecuciones, comparador de versiones, análisis de impacto y causa raíz, catálogo frente a observado, gobierno y redacción por rol, exportación de eventos y laboratorio con oráculo independiente) | **Disponible** |
| Data Governance (la gobernanza como cadena verificable: responsabilidad, política, decisión, obligación aplicada y evidencia; motor de políticas con puntos de decisión y de aplicación, oráculo independiente, diez incidentes y laboratorio; políticas y datos ficticios, sin afirmar cumplimiento legal) | **En el código, 16 capítulos** (Fase 10, E1 en curso); sin publicar en GitHub Pages: [docs/data-governance/](docs/data-governance/) |
| Master Data Management · DataOps y observabilidad | Planificadas: **no disponibles** (sin código ni enlace) |

## Estado vigente (2026-12-10)

- **Simuladores disponibles: ocho, con 125 capítulos** (Batch vs. Stream, 13; ETL vs. ELT, Data Quality, Integración vs. Federación, Medallion, Carga completa, carga incremental y CDC, Data Warehouse vs. Data Lake vs. Lakehouse y Data Lineage, 16 cada uno). Planificados, sin código: `data-governance`, `mdm` y `dataops`. La documentación de Data Lineage, con la guía docente, el banco de preguntas, los incidentes y las métricas generados desde el código, está en [docs/data-lineage/](docs/data-lineage/guia-docente.md). La documentación de CDC está en [docs/change-data-capture/README.md](docs/change-data-capture/README.md) y la de Data Warehouse vs. Data Lake vs. Lakehouse en [docs/warehouse-lake-lakehouse/](docs/warehouse-lake-lakehouse/informe-final.md) (empezar por el [informe final](docs/warehouse-lake-lakehouse/informe-final.md); no tiene README).
- **Fase 9 completada** (Data Lineage, octavo simulador) y **publicada en GitHub Pages**: https://carlos-paezf.github.io/Data_Visual_Lab/ se despliega con el workflow «Publicar en GitHub Pages» (`.github/workflows/pages.yml`) y el último despliegue, sobre `b66b6c0`, terminó con éxito. Su `catalog.json` declara `app.commit` `b66b6c0…`, `schemaVersion` 1 y los 8 simuladores `available`. Data Lineage ofrece los modos presentación, exploración y evaluación (sin «laboratorio»; el laboratorio es su capítulo 16). Procedimiento y contrato de URL: [docs/github-pages.md](docs/github-pages.md).
- **Fase 10 (Data Governance) en curso** (Incremento E1): el simulador está implementado en el código (16 capítulos, 10 incidentes, laboratorio) y su documentación está en [docs/data-governance/](docs/data-governance/), pero todavía no está publicado en GitHub Pages ni forma parte de las cifras vigentes de arriba (ocho simuladores publicados). MDM y DataOps siguen planificadas.
- **Cifras vigentes** (tras integrar GitHub Pages, `b66b6c0`; detalle de Pages en [docs/github-pages.md](docs/github-pages.md) y de la última regresión integral en [docs/data-lineage/regresion.md](docs/data-lineage/regresion.md)):
  - `tsc` sin errores; Vitest 163 archivos / 3.978 pruebas.
  - `npm run e2e:pages` (Chromium y WebKit, build local servido bajo `/Data_Visual_Lab/`): 22 de 22.
  - Regresión dirigida tras la fusión (Data Lineage, plataforma, armazón y smoke, en Chromium y WebKit): 271 de 271.
  - La última regresión integral N5 de los ocho simuladores se ejecutó sobre `68fd498`, antes de integrar Pages: Vitest 158 archivos / 3.834 pruebas; Playwright 4.299 aprobadas, 3 omitidas y 2 fallidas en WebKit (entorno), aprobadas al repetirlas aisladas.
  - Firefox figura en `playwright.config.ts` pero no arranca en el equipo de desarrollo (`spawn UNKNOWN`): limitación aceptada, no verificado.
  - Benchmarks de Data Lineage: [docs/data-lineage/benchmarks.md](docs/data-lineage/benchmarks.md).
- **Cifras históricas** (cierres de fases anteriores, no son la regresión actual): Fase 8, siete simuladores, Vitest 121 archivos / 2.984 pruebas sobre `348e31a` y 124 / 3.069 sobre `b53c1f9` ([docs/warehouse-lake-lakehouse/regresion.md](docs/warehouse-lake-lakehouse/regresion.md)); Fase 5, Vitest 651 y Playwright 771 (Chromium) / 768 + 3 omitidas (WebKit); Fase 6, Vitest 1.357 (40 archivos) y E2E 2.049 aprobadas, 3 omitidas, 0 fallos; Fase 7, Vitest 59 archivos / 1.787 pruebas y Playwright de seis simuladores 3.288 aprobadas, 3 omitidas y 5 fallidas durante ediciones concurrentes (aprobadas al repetirlas aisladas), E2E de CDC 1.180 ([docs/change-data-capture/regresion.md](docs/change-data-capture/regresion.md)).

Todo lo que se ve —paquetes o registros, código resaltado, explicaciones, métricas y gráficas— se deriva del motor
determinístico de cada simulador (eventos discretos en Batch vs. Stream; operaciones tabulares en ETL vs. ELT; reglas declarativas evaluadas celda a celda en Data Quality; consulta tipada planificada como DAG de operadores sobre fuentes simuladas, con referencia independiente, en Integración vs. Federación; promoción entre capas con contratos, gates, versiones y linaje, también con oráculo independiente, en Medallion; función pura sobre un guion de transacciones de origen y un log sintético, con oráculo independiente, en Change Data Capture; consultas acotadas, tablas con metadatos y transacciones, y modelo de costos sobre almacenamiento de objetos simulado, con oráculo independiente, en Data Warehouse vs. Data Lake vs. Lakehouse; linaje emitido por las operaciones del motor y contrastado con un oráculo independiente, en Data Lineage). No hay backend, IA ni peticiones a red externa. Resolución recomendada para proyectar:
1920×1080 o superior; el diagrama es legible desde 1280×720 (maquetación compacta).

## Requisitos

- Node.js 20 o superior y npm.

## Instalación y ejecución

```powershell
npm install
```

```powershell
npm run dev
```

Abrir http://localhost:5173. Para clase se recomienda pantalla completa (tecla `F`).

Versión estática (se puede servir desde cualquier carpeta o abrir con un servidor de archivos):

```powershell
npm run build
```

```powershell
npm run preview
```

## Pruebas

| Comando | Qué ejecuta |
|---|---|
| `npm run typecheck` | Verificación de tipos (TypeScript estricto) |
| `npm test` | Pruebas unitarias y de integración (Vitest; 651 al cierre de la Fase 5, histórico; vigente: 163 archivos / 3.978 pruebas tras integrar GitHub Pages (`b66b6c0`); 124 archivos / 3.069 sobre el código final de la Fase 8 y 59 / 1.787 al cierre de la Fase 7 son históricas) |
| `npm run e2e` | Pruebas de extremo a extremo, resoluciones y accesibilidad (Playwright; al cierre de la Fase 5: 771 en Chromium, 768 + 3 omitidas en WebKit). Incluye Firefox, que no arranca en el equipo de desarrollo |
| `npx playwright test --project=chromium --project=webkit` | La misma batería en los dos navegadores verificados |
| `npm run e2e:pages` | Suite de publicación (`e2e-pages/pages.spec.ts`, Chromium y WebKit) contra el build servido bajo `/Data_Visual_Lab/`; requiere `npm run build` previo (22 de 22 sobre `b66b6c0`) |
| `npm run bench` | Benchmarks de los motores (`bench/*.bench.ts`: Batch vs. Stream, ETL vs. ELT, Data Quality, Integración vs. Federación, Medallion, Change Data Capture; el simulador de Data Warehouse vs. Data Lake vs. Lakehouse se mide solo en la interfaz con `scripts/bench-wll-ui.mjs`) |
| `npx vitest run --config vitest.bench.config.ts bench/ivf.bench.ts` | Solo el motor de Integración vs. Federación (análogo para `etl`, `dq`, `engine`) |
| `node scripts/bench-ivf-ui.mjs <etiqueta>` | Interfaz de IvF (requiere un servidor; ver `docs/integration-vs-federation/benchmarks.md`) |
| `node scripts/capturas.mjs` | Regenera las capturas de `docs/capturas/` (requiere `npm run dev` activo) |

La primera vez que se ejecute Playwright en otro equipo: `npx playwright install chromium webkit`.

Las cifras de la tabla son las del cierre de la Fase 5 salvo `npm test` (históricas; las vigentes están en «Estado vigente»). Al ejecutar Playwright por archivo hay que nombrar cada spec: un glob como `e2e/wll*.spec.ts` se interpreta como expresión regular y solo selecciona `wll.spec.ts` ([docs/pruebas.md](docs/pruebas.md)). Regresión completa de la Fase 6 (Medallion), ejecutada sobre el commit `079e93a`: Vitest 1357/1357 (40 archivos); E2E 2049 pasadas, 3 omitidas y 0 fallos, en Chromium y WebKit (Firefox no arranca en el equipo de desarrollo). Las 3 omisiones son pruebas de capturas que solo escriben desde Chromium (`e2e/dq.spec.ts` y `e2e/ivf.spec.ts`; ver [docs/pruebas.md](docs/pruebas.md)). La Fase 6 está publicada en GitHub (`e0caf08`, posterior a `079e93a`). Detalle: [docs/medallion/regresion.md](docs/medallion/regresion.md) y [docs/medallion/pruebas.md](docs/medallion/pruebas.md).

## Atajos de teclado

| Tecla | Acción |
|---|---|
| `Espacio` | Reproducir / pausar (con un botón enfocado, lo activa) |
| `←` `→` | Retroceder / avanzar una operación |
| `R` | Reiniciar el capítulo |
| `F` | Pantalla completa |
| `C` | Mostrar / ocultar código |
| `M` | Mostrar / ocultar métricas |
| `G` | Modo guiado (solo Batch vs. Stream; pausas con pregunta; no disponible en evaluación) |
| `D` | Panel del docente (modos Exploración y Laboratorio) |
| `P` | Alternar Presentación / Exploración |
| `1`–`4` | Nivel de profundidad (solo Batch vs. Stream) |
| `Esc` | Cerrar inspector / paneles |

## Documentación

- [Arquitectura y contratos de extensión](docs/arquitectura.md)
- [Estándar de desarrollo de simuladores](docs/simulation-development-standard.md) y [plantilla de especificación](docs/plantilla-especificacion-simulador.md)
- [Guía del docente](docs/guia-docente.md)
- [Glosario](docs/glosario.md)
- [Motor de simulación](docs/motor-de-simulacion.md) y [escenarios](docs/escenarios.md)
- [Pruebas y matriz de cierre](docs/pruebas.md)
- [Benchmarks](docs/benchmarks.md)
- [Registro de hallazgos de la Fase 2](docs/registro-hallazgos-fase-2.md) (incluye el informe de QA adversarial)
- [Registro de hallazgos de la Fase 2.1](docs/registro-hallazgos-fase-2-1.md) (cierre técnico y segunda revisión independiente)
- [Registro de hallazgos de la Fase 2.2](docs/registro-hallazgos-fase-2-2.md) (extracción del núcleo compartido)
- [Núcleo compartido y guía para incorporar un simulador](docs/nucleo-compartido.md)
- [Limitaciones y evolución](docs/limitaciones-y-evolucion.md)
- **ETL vs. ELT** (`docs/etl-vs-elt/`): [arquitectura](docs/etl-vs-elt/arquitectura.md), [dominio](docs/etl-vs-elt/dominio.md), [contratos](docs/etl-vs-elt/contratos.md), [motor](docs/etl-vs-elt/motor.md), [escenarios](docs/etl-vs-elt/escenarios.md), [reglas](docs/etl-vs-elt/reglas.md), [linaje](docs/etl-vs-elt/linaje.md), [métricas](docs/etl-vs-elt/metricas.md), [guía docente](docs/etl-vs-elt/guia-docente.md), [preguntas](docs/etl-vs-elt/preguntas.md), [pruebas](docs/etl-vs-elt/pruebas.md), [benchmarks](docs/etl-vs-elt/benchmarks.md), [hallazgos de la Fase 3](docs/etl-vs-elt/registro-hallazgos-fase-3.md), [limitaciones](docs/etl-vs-elt/limitaciones.md) y [especificación](docs/especificaciones/etl-vs-elt.md)
- **Data Quality & Integrity** (`docs/data-quality/`): [arquitectura](docs/data-quality/arquitectura.md), [dominio](docs/data-quality/dominio.md), [dimensiones](docs/data-quality/dimensiones.md), [reglas y métricas](docs/data-quality/reglas-y-metricas.md), [perfilamiento](docs/data-quality/perfilamiento.md), [integridad](docs/data-quality/integridad.md), [remediación](docs/data-quality/remediacion.md), [ML](docs/data-quality/ml.md), [gobernanza](docs/data-quality/gobernanza.md), [generador y verdad de referencia](docs/data-quality/generador-y-verdad.md), [escenarios](docs/data-quality/escenarios.md), [guía docente](docs/data-quality/guia-docente.md), [pruebas](docs/data-quality/pruebas.md), [benchmarks](docs/data-quality/benchmarks.md), [hallazgos](docs/data-quality/hallazgos.md), [limitaciones](docs/data-quality/limitaciones.md) y [bitácora](docs/data-quality/bitacora.md)
- **Integración vs. Federación** (`docs/integration-vs-federation/`): [arquitectura](docs/integration-vs-federation/arquitectura.md), [dominio](docs/integration-vs-federation/dominio.md), [fuentes y conectores](docs/integration-vs-federation/fuentes-y-conectores.md), [planificador y operadores](docs/integration-vs-federation/planificador-y-operadores.md), [vigencia, caché y materialización](docs/integration-vs-federation/vigencia-cache-y-materializacion.md), [métricas y costos](docs/integration-vs-federation/metricas-y-costos.md), [seguridad, gobernanza y linaje](docs/integration-vs-federation/seguridad-gobernanza-y-linaje.md), [escenarios e incidentes](docs/integration-vs-federation/escenarios-e-incidentes.md), [guía docente](docs/integration-vs-federation/guia-docente.md), [preguntas](docs/integration-vs-federation/preguntas.md), [pruebas](docs/integration-vs-federation/pruebas.md), [benchmarks](docs/integration-vs-federation/benchmarks.md), [hallazgos](docs/integration-vs-federation/hallazgos.md), [limitaciones](docs/integration-vs-federation/limitaciones.md) y [bitácora](docs/integration-vs-federation/bitacora.md)
- [Preparación para la Arquitectura Medallion](docs/preparacion-medallion.md) (evaluación previa a la Fase 6)
- **Arquitectura Medallion** (`docs/medallion/`, Fase 6): [índice](docs/medallion/README.md), [especificación](docs/medallion/especificacion.md), [arquitectura](docs/medallion/arquitectura.md), [dominio](docs/medallion/dominio.md), [contratos](docs/medallion/contratos.md), [gates](docs/medallion/gates.md), [cuarentena](docs/medallion/cuarentena.md), [versionado](docs/medallion/versionado.md), [reprocesamiento](docs/medallion/reprocesamiento.md), [linaje](docs/medallion/linaje.md), [gobernanza](docs/medallion/gobernanza.md), [observabilidad](docs/medallion/observabilidad.md), [escenarios](docs/medallion/escenarios.md), [incidentes](docs/medallion/incidentes.md), [guía docente](docs/medallion/guia-docente.md), [preguntas](docs/medallion/preguntas.md), [pruebas](docs/medallion/pruebas.md), [benchmarks](docs/medallion/benchmarks.md), [regresión](docs/medallion/regresion.md), [limitaciones](docs/medallion/limitaciones.md), [cobertura académica](docs/medallion/cobertura-academica.md), [bitácora](docs/medallion/bitacora.md) y [hallazgos](docs/medallion/hallazgos.md)
- **Carga completa, carga incremental y CDC** (`docs/change-data-capture/`, Fase 7): [índice](docs/change-data-capture/README.md), [especificación](docs/change-data-capture/especificacion.md), [arquitectura](docs/change-data-capture/arquitectura.md), [dominio](docs/change-data-capture/dominio.md), [contratos](docs/change-data-capture/contratos.md), [incidentes](docs/change-data-capture/incidentes.md), [escenarios](docs/change-data-capture/escenarios.md), [pruebas](docs/change-data-capture/pruebas.md), [regresión](docs/change-data-capture/regresion.md), [benchmarks](docs/change-data-capture/benchmarks.md), [limitaciones](docs/change-data-capture/limitaciones.md), [cobertura académica](docs/change-data-capture/cobertura-academica.md), [guía docente](docs/change-data-capture/guia-docente.md) y [banco de preguntas](docs/change-data-capture/preguntas.md)
- **Data Warehouse vs. Data Lake vs. Lakehouse** (`docs/warehouse-lake-lakehouse/`, Fase 8): [informe final](docs/warehouse-lake-lakehouse/informe-final.md), [especificación](docs/warehouse-lake-lakehouse/especificacion.md), [bitácora](docs/warehouse-lake-lakehouse/bitacora.md), [hallazgos](docs/warehouse-lake-lakehouse/hallazgos.md), [incidentes](docs/warehouse-lake-lakehouse/incidentes.md), [métricas](docs/warehouse-lake-lakehouse/metricas.md), [guía docente](docs/warehouse-lake-lakehouse/guia-docente.md), [banco de preguntas](docs/warehouse-lake-lakehouse/banco-preguntas.md), [limitaciones](docs/warehouse-lake-lakehouse/limitaciones.md), [regresión](docs/warehouse-lake-lakehouse/regresion.md) y [benchmarks](docs/warehouse-lake-lakehouse/benchmarks.md)
- **Data Lineage** (`docs/data-lineage/`, Fase 9): [informe final](docs/data-lineage/informe-final.md), [especificación](docs/data-lineage/especificacion.md), [arquitectura](docs/data-lineage/arquitectura.md), [guía docente](docs/data-lineage/guia-docente.md), [banco de preguntas](docs/data-lineage/banco-preguntas.md), [incidentes](docs/data-lineage/incidentes.md), [métricas](docs/data-lineage/metricas.md), [regresión](docs/data-lineage/regresion.md), [benchmarks](docs/data-lineage/benchmarks.md), [limitaciones](docs/data-lineage/limitaciones.md), [hallazgos](docs/data-lineage/hallazgos.md) y [bitácora](docs/data-lineage/bitacora.md)
- [Publicación en GitHub Pages, enlaces profundos y `catalog.json`](docs/github-pages.md)
- [Metodología de trabajo con agentes (Opus–Sonnet–Haiku)](docs/metodologia-agentes.md)
- [Revisiones de la Fase 1](docs/revisiones.md) (histórico)
- Capturas: `docs/capturas/`

Navegadores: verificada con Playwright en Chromium y WebKit. Firefox no se ha probado (el navegador de pruebas no arranca en el equipo de desarrollo).
