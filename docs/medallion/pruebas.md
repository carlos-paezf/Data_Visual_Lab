# Pruebas del simulador Medallion

Inventario de las suites, qué cubren y cómo ejecutarlas. Las cifras de ejecución y la regresión final están en [regresion.md](regresion.md) (la escribe otro agente); los tiempos del motor y de la interfaz,
en [benchmarks.md](benchmarks.md). Las pruebas generales de la plataforma están en [../pruebas.md](../pruebas.md).

## Ejecución

| Orden | Qué hace |
|---|---|
| `npm run typecheck` | TypeScript sin emitir (`tsc --noEmit`) |
| `npm test` | Vitest (pruebas unitarias y de contenido, entorno Node) |
| `npm run e2e` | Playwright (proyectos `chromium`, `firefox` y `webkit`; también `e2e:chromium`, `e2e:webkit`, `e2e:firefox`). La regresión de la Fase 6 se ejecutó en Chromium y WebKit |
| `npm run bench` | Vitest con `vitest.bench.config.ts` (benchmark del laboratorio, `bench/medallion.bench.ts`) |
| `npm run build` | `tsc --noEmit` y `vite build` |

Estado reportado en la bitácora al cierre de la implementación: `tsc` limpio; Vitest 40 archivos y 1357 pruebas pasadas; Playwright en Chromium y WebKit con 2049 pasadas, 3 omitidas y 0 fallos (unos 25 minutos).
Es lo que registró el implementador del dominio y de la interfaz; la verificación final independiente es [regresion.md](regresion.md). Estado posterior (2026-12-08): esas cifras corresponden al commit `079e93a`; la Fase 6 está publicada en `e0caf08`.

## Pruebas de Vitest (`tests/medallion-*.test.ts`)

Los números son bloques `it(...)` del archivo (algunos se expanden en varios casos, p. ej. uno por incidente o por capítulo).

| Archivo | Bloques | Qué cubre |
|---|---|---|
| `medallion-domain.test.ts` | 33 | Escenario base v1 (cifras 280.000, 4/3/1, Bogotá 175.000), contratos, gates y políticas, inmutabilidad y trazabilidad de correcciones, versiones v2 y v3 y reintento, linaje que reconstruye indicadores, fallos, checkpoints y excepciones, configuraciones inválidas y métricas |
| `medallion-units.test.ts` | 11 | Primitivas observables, decisión de gate por política, Time Travel, diferencias y retención |
| `medallion-reference.test.ts` | 18 | Equivalencia del motor con el **oráculo independiente** (`reference.ts`), propiedades con datos aleatorios, determinismo y retroceso, casos límite |
| `medallion-adversarial.test.ts` | 220 | Requisitos D-B1; motor frente a oráculo con concesiones (fuzz); invariantes (conservación, publicación atómica, inmutabilidad); huella de configuración y reanudación; validación de la petición; datos del llamador (prototipos, valores extraños); revisión independiente VB-03…VB-14 (base APPEND con huella compatible, APPEND equivale a ejecución desde cero, identidad de correcciones, duplicado entre lotes) |
| `medallion-governance.test.ts` | 34 | Clasificación, minimización, seudonimización; roles y acceso por capa; retención y eliminación controlada; evolución de esquemas (D.2); Backfill, restauración, rollback y tiempos (D.4); reglas y contratos versionados con oráculo `rules-v2` (D.5) |
| `medallion-incidents.test.ts` | 26 | Catálogo I01–I18 completo; cada incidente cambia el resultado del motor (resultado, recuentos, publicación o linaje); combinaciones con reintentos y versiones |
| `medallion-lab.test.ts` | 46 | Laboratorio: reproducibilidad por semilla, rechazo controlado de configuraciones inválidas (`labAccept`), solicitado/aceptado/efectivo, equivalencia con `labReference`, invariantes, ningún indicador no disponible como 0, presets y comparación de estrategias, plan de ejecuciones, estado, hipótesis previa y candado |
| `medallion-module.test.ts` | 44 | Registro del módulo y capítulos, correspondencia narrativa-dominio, código ilustrativo, preguntas y candado, glosario y terminología, orden de capítulos, registro de escenarios y variantes, enrutado de vistas, el candado no distingue aprobado de bloqueado (VC-01), `inc-flow` no adelanta el resultado (VC-02), pruebas de interfaz del lote U |
| `medallion-content.test.ts` | 34 | Cierre de cada capítulo, limitaciones declaradas, narrativa derivada del manifiesto, listados de código, glosario alineado con el motor, cifras de la prosa frente al motor |
| `medallion-docs.test.ts` | 10 | `guia-docente.md`, `preguntas.md`, `capitulos.md` y `escenarios.md` coinciden con lo generado desde el código (`UPDATE_MED_DOCS=1` los regenera); guía y pregunta por capítulo, ids únicos, claves de evidencia y revelación registradas, escenarios referenciados existentes |
| `medallion-e1.test.ts`, `-e2.test.ts`, `-e3.test.ts` | 15, 13, 27 | Incrementos de interfaz E1 (capítulos 6, 7, 8), E2 (9, 11, 12) y E3 (10, 13, 14, 15): contenido, cifras derivadas del motor, listados de código sincronizados, vistas bajo el candado y sin él, sin adelantar el estado final |

Otras suites compartidas que ejercen Medallion: `shared-core.test.ts` y `shared-random.test.ts` (el generador `mulberry32` conserva exactamente las secuencias previas y la salida de cada generador no cambia).

### Qué garantizan en conjunto

- **Equivalencia con el oráculo**: el motor y `reference.ts` (implementación aparte, sin importar `pipeline.ts`) dan los mismos resultados con datos del escenario, aleatorios y con concesiones.
- **Invariantes**: conservación (originales = aceptados + rechazados + duplicados + retenidos), publicación atómica, inmutabilidad de versiones, determinismo, APPEND equivalente a ejecución desde cero salvo la excepción declarada.
- **Cifras canónicas** de la prosa frente al motor: no hay números de resultado escritos a mano sin una prueba que los compare.
- **Candado**: las vistas no filtran el resultado bajo Evaluación; las variantes aparecen con rótulos neutros.
- **Datos hostiles**: nombres como `__proto__`, entregas mal formadas, instantes no enteros, enumerados con espacios.

## Pruebas de extremo a extremo (`e2e/medallion*.spec.ts`)

| Archivo | Tests | Qué cubre |
|---|---|---|
| `medallion.spec.ts` | 9 | Biblioteca y carga diferida, recorrido de los capítulos 1–5 con el escenario v1, candado de evaluación, vistas del escenario, accesibilidad con axe a 1280×720 |
| `medallion-e1.spec.ts` | 11 | Capítulos 6, 7 y 8, candado de evaluación y accesibilidad |
| `medallion-e4.spec.ts` | 4 | Laboratorio del capítulo 16 |
| `medallion-u.spec.ts` | 19 | Lote U: objetivo de la cabecera en dos líneas (R3-01), texto SVG dentro de su caja (R3-03), valores por defecto de la Presentación (R3-04), narrativa a 720p (R3-05), regiones desplazables enfocables (R3-06), foco del inspector de registro (R3-07), laboratorio sin transporte ni métricas ajenas (R3-08), desbordes a 2560 y 3840 (R3-09), tipografía mínima de 12 px (R3-10), prerrequisito, conclusión y limitaciones (R3-11), claves únicas y retroceso exacto (R4-02), fugas del estado final bajo el candado (R4-03), rótulos de variante (R4-04) |

La regresión de la Fase 6 los ejecutó en `chromium` y `webkit`. Los E2E usan la interfaz y los atributos `data-*` públicos; los ganchos `window.__dvl_med` y `window.__dvl_lab` solo existen en desarrollo o con `VITE_DVL_BENCH=1`. `__dvl_medallion` no existe. Las 3 pruebas omitidas de la regresión no son de Medallion: son capturas de `e2e/dq.spec.ts:917` y `e2e/ivf.spec.ts:1142` que solo escriben desde Chromium.

## Benchmarks

`bench/medallion.bench.ts` mide `labExecute` (motor + referencia independiente) con 100, 500, 2.000, 5.000 y 10.000 registros, mediana de 5 ejecuciones, en dos perfiles (un lote con `merge`; cuatro lotes con APPEND).
Resultados y la capacidad oficial del laboratorio: [benchmarks.md](benchmarks.md).

## Lo que no se prueba (y por qué)

- No se prueban relojes reales ni entornos de motores (Delta Lake, Iceberg, Spark): el simulador no los ejecuta.
- La accesibilidad automática (axe) no sustituye una revisión con lector de pantalla.
