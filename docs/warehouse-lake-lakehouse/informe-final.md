# Informe final · Fase 8: Data Warehouse vs. Data Lake vs. Lakehouse

Fecha: 2026-12-10. Dirección técnica: Opus. Sin push: todos los commits de la fase son locales.

## Veredicto

**GO.** El séptimo simulador (`warehouse-lake-lakehouse`) está completo, verificado y documentado.
- La puerta F8 sobre CDC quedó cerrada. R3-03 se aceptó como limitación parcial.
- Las cuatro revisiones independientes y la re-verificación de los hallazgos críticos y altos dejaron todos los defectos corregidos o declarados.
- Ninguna limitación vigente bloquea el uso docente.

**Preparación para Data Lineage: lista, con dos recomendaciones** (ver al final). La fase de Data Lineage no se ha iniciado.

## Qué se entregó

- **Puerta F8-G01..G08 sobre CDC** (commit `786950b`):
  - regresión estable;
  - política numérica sin BigInt, con utilidades compartidas en `src/shared/numeric`;
  - configuraciones extremas;
  - keyframes adaptativos y estimador recalibrado;
  - R3-03 (aceptada como limitación parcial);
  - oráculo;
  - sincronía documental de incidentes.
- **Especificación normativa** ([especificacion.md](especificacion.md)):
  - perfiles Warehouse, Lake y Lakehouse;
  - escenarios S0, S1 y S2 con cifras fijadas antes de implementar;
  - contratos K1–K6 e invariantes I1–I22;
  - Apéndice A con 16 resoluciones de la coplanificación.
- **Motor determinista y local** (`domain/`):
  - formatos de archivo (incluido un Parquet didáctico), almacén de objetos, catálogo y particionado;
  - consultas acotadas (sin SQL arbitrario) con plan, poda y traza por archivo; el plan coincide con la traza (I22);
  - formato de tabla: commits con CAS, CoW/MoR, borrados por posición y por igualdad, tres políticas de concurrencia, versiones y time travel, retención, compactación y evolución de esquema;
  - Warehouse, y Lake no atómico;
  - costos ilustrativos, gobernanza (roles, enmascarado, umbral de celda, auditoría) y laboratorio con estimador.
- **Oráculo independiente** (`domain/reference.ts`).
- **18 incidentes reproducibles** con evidencia y recuperación ([incidentes.md](incidentes.md), generado y verificado por `tests/wll-docs.test.ts`).
- **Interfaz:**
  - 16 capítulos en 4 modos y 12 vistas especializadas (Storage, File Format, Parquet, Metadata, Transaction, Snapshot, Compaction, Workload & Cost, Governance, plan de consulta, poda y comparador), más el laboratorio (`components/lab/`);
  - métricas con `null` y su motivo;
  - candado de evaluación sin fugas;
  - glosario ampliado;
  - accesibilidad verificada con axe;
  - presupuesto de maquetación `clamp(220px, 34vh, 440px)`.
- **Documentación** en `docs/warehouse-lake-lakehouse/`:
  - especificación, bitácora, hallazgos y limitaciones;
  - regresión, benchmarks y este informe;
  - incidentes, métricas, guía docente y banco de preguntas, estos cuatro generados.

  También se actualizaron los documentos generales y la metodología, que ahora incluye la regla de congelación y la de enlaces de dependencias.

## Calidad y verificación

- **Revisiones independientes** sobre la base congelada `64b14c9`:
  - R1, Ingeniería de datos (Opus);
  - R2, Transacciones y gobernanza (Opus);
  - R3, Frontend, pedagogía, accesibilidad y rendimiento (Sonnet);
  - R4, QA adversarial (Sonnet).

  Las cuatro concluyeron «apto con condiciones». Hallazgos críticos y altos: R2-01 (fuga por alias), R2-02 (huella obsoleta tras un rebase), R3-01 (solapes) y R3-02 (JSON crudo). Se corrigieron con pruebas de regresión en `348e31a`.
- **Re-verificación independiente** (Opus, sobre `348e31a`):
  - R2-02, R3-01 y R3-02 quedaron cerrados.
  - R2-01 quedó parcial y aparecieron N1–N6, entre ellos N3 (alta): un borrado por igualdad no chocaba con un overwrite de la misma partición.
  - Todo se corrigió en `fbabd9c`, salvo la reconstrucción de filas por agregados con k=2, que queda declarada.
  - Detalle en [hallazgos.md](hallazgos.md).
- **Regresión** ([regresion.md](regresion.md)):
  - 7 simuladores sobre `348e31a`: `tsc` limpio, Vitest 2.984/2.984 y Playwright en Chromium y WebKit con 4.063 aprobadas y 3 omitidas.
  - 2 timeouts de WebKit por carga concurrente; se clasificaron como fallos de entorno y pasaron al repetirse aislados.
  - Código final (`b53c1f9`) sin carga: Vitest 3.069/3.069 con timeouts por defecto y specs WLL 684/684, en una sola pasada.
- **Rendimiento** ([benchmarks.md](benchmarks.md), build de producción):
  - Capacidad oficial del laboratorio: 5.000 registros. Con el perfil por defecto tarda ≤ 86 ms en Chromium y ≤ 172 ms en WebKit; el peor perfil aceptado tarda ≤ 1,38 s en WebKit, con aviso previo.
  - Capacidad experimental: 10.000 registros, hasta 1,45 s en WebKit con perfiles pesados; el estimador rechaza el perfil más pesado.
  - Cambiar de capítulo cuesta ≤ 20 ms en Chromium y ≤ 34 ms en WebKit.
  - El paso a paso queda en el suelo de pintado en Chromium.
  - Sin errores de consola. En todas las ejecuciones el resultado coincide con el oráculo.

## Limitaciones vigentes

Detalle en [limitaciones.md](limitaciones.md).

- **Navegadores:** Firefox no se ha verificado porque no arranca en este entorno.
- **Gobernanza:**
  - k=2 no es k-anonimato: se pueden reconstruir filas combinando agregados.
  - El seudónimo es reversible.
  - Ordenar por una columna enmascarada revela el orden.
  - La clave del `join` no pasa por la autorización de columnas.
  - El candado de evaluación es pedagógico.
- **Laboratorio síncrono** (sin Web Workers): sus tiempos dependen del equipo.
- **Modelo:** sin SQL real, sin nube y sin formatos binarios reales. Los costos son ilustrativos. El retry aborta en lugar de fusionar cuando un overwrite comparte partición con otra escritura.
- **Pruebas:** bajo carga paralela aparecen timeouts aislados que pasan al repetirse. No se tocaron timeouts ni aserciones.

## Preparación para Data Lineage

La plataforma está lista para un octavo simulador:
- Catálogo y contrato de módulo probados con siete consumidores.
- Utilidades numéricas compartidas.
- Metodología con reglas de congelación, de enlaces de dependencias y de specs nombrados.
- La entrada `data-lineage` sigue `planned` en `src/platform/catalog.ts`.

Recomendaciones antes de empezar (ninguna bloquea):
1. **Duración de la regresión.** El Playwright completo de 7 simuladores ya tarda 2 h con 2 workers. Conviene una estrategia de regresión por capas, con todo el simulador nuevo y un muestreo estable de los demás, o más workers en un entorno sin carga.
2. **Tamaño del paquete.** El chunk compartido `App-*.js` pesa 791 kB (222 kB gzip) y Vite avisa por encima de 500 kB. Un octavo simulador lo agravaría. Conviene cargar cada simulador de forma diferida (`import()`), o declararlo como decisión.

## Commits de la fase

| Commit | Contenido |
|---|---|
| `786950b` | Puerta F8-G01..G08 sobre CDC |
| `bdef6f0` | Incremento B: dominio, oráculo y pruebas |
| `3cdd91d` | Incremento C: capítulos 1 y 9 |
| `759cf49` | Incremento D: capítulos 2–8, registro de experiencias y vistas |
| `64b14c9` | Incremento E: capítulos 10–16 y laboratorio |
| `348e31a` | Correcciones de R1–R4 |
| `fbabd9c` | Correcciones de la re-verificación (R5) |
| `b53c1f9` | Script de benchmark y limitaciones |
| `69468a2` | Benchmark sin caché y regresión |
| (este) | Cierre: benchmarks, hallazgos R5, informe y documentación general |

## Metodología

- **Reparto de modelos:**
  - Opus dirigió la puerta, la especificación, la política numérica, las causas raíz, R1, R2 y la re-verificación, la integración, los commits y este informe.
  - Sonnet implementó B–E, las correcciones R1–R5, el script de benchmark y la documentación general, y se encargó de R3 y R4.
  - Haiku hizo el inventario documental de la puerta.

  Los modelos se registran tal como se solicitaron ([bitácora](bitacora.md)).
- **Excepciones de Opus:**
  - la prueba del estimador `wll-b3b-lab`, que pasó a medir tiempo de CPU;
  - la raíz `wll` en `tests/extensibility.test.ts`;
  - la semilla por iteración en el script de benchmark.
- **Incidente de entorno:** se borró parte de `node_modules` al eliminar una copia que lo enlazaba. Se restauró con `npm ci`, con autorización del usuario, y dio origen a la regla de enlaces de dependencias.
