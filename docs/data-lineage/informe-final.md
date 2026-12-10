# Informe final · Fase 9: Data Lineage

Fecha: 2026-12-10. Dirección técnica: Opus. Sin push: todos los commits de la fase son locales.

## Veredicto

**GO.** El octavo simulador (`data-lineage`) está completo, verificado y documentado.

- El gate F9 quedó cerrado:
  - G01: N3 y N2 cerrados; D1 y D2 corregidos.
  - G02: regresión por niveles.
  - G03: glosario diferido.
- Pasaron cuatro revisiones independientes y tres re-verificaciones. No queda abierto ningún hallazgo crítico, alto ni medio.
- La regresión integral N5 de los ocho simuladores pasó tras repetir aislados dos fallos de entorno, ninguno de Data Lineage.
- Ninguna limitación vigente bloquea el uso docente.

**Preparación para la Fase 10: lista, con tres recomendaciones** (ver al final). El noveno simulador y Agentic Campus no se han iniciado.

## Qué se entregó

- **Especificación normativa** ([especificacion.md](especificacion.md)):
  - escenario S0 y variantes E1–E8, con cifras fijadas antes de implementar;
  - contratos e invariantes I1–I23;
  - 12 incidentes y 8 pares incompatibles.
- **Motor determinista y local** (`domain/`):
  - pipeline acotado (proyección, reglas, deduplicación, `join`, agregación) que emite su propio linaje en los niveles de registro, columna y tabla, con roles de arista (`value`, `filter`, `control`, `integration`);
  - versionado por contenido, épocas y consultas as-of;
  - consultas de linaje upstream y downstream, rutas, impacto potencial frente a efectivo (I7), causa raíz con disposición de filas retiradas, contribuciones a una celda y reconciliación con el catálogo declarado;
  - redacción en un único punto (`redactResult`/`resolveValue`) y cotas de consulta y de `join` (`fan-out-limit`).
- **Oráculo independiente** (`domain/reference.ts`, solo importa tipos) y matriz escenarios × invariantes contra el motor y las consultas reales.
- **12 incidentes reproducibles** con evidencia de activación y recuperación ([incidentes.md](incidentes.md), generado y verificado por `tests/dl-docs.test.ts`).
- **Interfaz:**
  - 16 capítulos en 3 modos (presentación, exploración y evaluación);
  - vistas de grafo, columnas, ejecuciones, comparador de versiones, impacto, causa raíz, discrepancias con el catálogo, contribuciones, gobierno y exportación JSON con forma de OpenLineage;
  - laboratorio de diagnóstico con 14 casos y predicciones, en el capítulo 16;
  - candado de evaluación con rótulos neutros;
  - aristas seleccionables con teclado;
  - glosario ampliado.
- **Documentación** en `docs/data-lineage/`:
  - especificación, arquitectura, bitácora, hallazgos, limitaciones, regresión, benchmarks y este informe;
  - guía docente, banco de preguntas, incidentes y métricas, estos cuatro generados desde el código.

  Se actualizaron también el README, `docs/arquitectura.md`, `docs/pruebas.md`, `docs/limitaciones-y-evolucion.md`, `docs/benchmarks.md` y el glosario.

## Calidad y verificación

- **Revisiones independientes** sobre `67ec30d`:
  - R1, Ingeniería de datos;
  - R2, Arquitectura del grafo y rendimiento;
  - R3, Gobierno, pedagogía y accesibilidad;
  - R4, QA adversarial.

  Las correcciones van en `7d3a660`.
- **Re-verificaciones independientes:**
  - V1 y V2 encontraron cierres parciales: `rootCause` aún cuadrático, I7 con keep-last y en los niveles de columna y tabla, y fugas del candado. Se corrigieron en `4039438`.
  - V3 confirmó cerrados los hallazgos críticos y altos y dejó residuos medios (copias idénticas, disposiciones tras un cambio de clave, dos preguntas). Se corrigieron en `68fd498`.

  Detalle en [hallazgos.md](hallazgos.md).
- **Regresión** ([regresion.md](regresion.md)):
  - N5 sobre `68fd498`: `tsc` limpio, Vitest 3834/3834 (158 archivos) y Playwright en Chromium y WebKit con 4299 aprobadas, 3 omitidas y 2 fallidas.
  - Las dos fallidas fueron en WebKit (`cdc-l5`, timeout; `dq`, axe a 3840×2160). Se clasificaron como de entorno y pasaron aisladas (380/380).
  - Data Lineage: `dl.spec.ts` 226/226 y `tests/dl-*` 716/716.
  - Build correcto, CSP presente, sin ganchos de prueba en `dist/` y `npm audit` sin vulnerabilidades.
- **Rendimiento** sin aciertos de caché, con una semilla nueva por repetición:
  - **Dominio en Node** ([../benchmarks.md](../benchmarks.md)), con N = 10 000:
    - `runPipeline` ≈ 0,36 s;
    - impacto efectivo ≈ 0,7–1,0 s;
    - `rootCause` ≈ 0,15–0,23 s (antes ≈ 30 s);
    - `contributions` < 0,1 s.
  - **Interfaz en producción** ([benchmarks.md](benchmarks.md)):
    - cambiar de capítulo, de variante o de paso: ≤ 35 ms en Chromium y medianas de 29–60 ms en WebKit;
    - laboratorio: ≤ 46 ms en Chromium y ≤ 106 ms en WebKit (p95);
    - 0 errores de consola;
    - chunk del simulador: 464 kB (134 kB gzip).

## Limitaciones vigentes

Detalle en [limitaciones.md](limitaciones.md).

- **Navegadores:** Firefox no se ha verificado porque no arranca en este entorno.
- **Modelo:**
  - el linaje lo emite un motor propio, sin herramientas reales;
  - OpenLineage es solo un concepto, sin validar el esquema ni enviar eventos;
  - los datos son sintéticos y `hash53` no es criptográfico.
- **Consultas:**
  - con copias idénticas, el impacto potencial es deliberadamente más ancho que el efectivo;
  - `rootCause` lista como máximo 20 candidatas y no indica cuándo recorta.
- **Laboratorio:**
  - es síncrono;
  - la interfaz usa el escenario por defecto (40 filas), así que el estimador y su rechazo solo actúan en el dominio;
  - las cotas de 1 000 y 10 000 filas solo están medidas en Node.
- **Gobierno:** la redacción y el candado son pedagógicos. Los datos viajan en el paquete.

## Preparación para la Fase 10

La plataforma está lista para un noveno simulador:
- Catálogo y contrato de módulo probados con ocho consumidores.
- Regresión por niveles (N1–N5) con validación de grupos.
- `ShellHeader` con rótulos neutros retrocompatibles.
- Vitest estable con 4 workers.

Recomendaciones (ninguna bloquea):
1. **Duración de la N5.** El Playwright completo ya tarda 2,5 h con 2 workers. Conviene reservar la N5 para el cierre de fase y usar N3 (el simulador nuevo más un muestreo) durante el desarrollo. También conviene revisar las esperas de axe en WebKit a 3840×2160, que miden a mitad de una transición.
2. **Tamaño del paquete.** Tres chunks de simulador superan el aviso de 500 kB (hasta 792 kB). El de Data Lineage queda por debajo. Si el noveno simulador supera ese umbral, conviene dividir sus vistas o declararlo como decisión.
3. **Escala del laboratorio de Data Lineage en la interfaz (opcional).** Si se quiere enseñar el costo del linaje a escala, habrá que exponer filas y versiones en el formulario y volver a medir con `scripts/bench-dl-ui.mjs`.

## Commits de la fase

| Commit | Contenido |
|---|---|
| `f563a80` | Gate F9: G01 D1/D2, G02, G03 e Incremento A |
| `22ff9fb` | Asignación de `g03-bundle` a su grupo |
| `2d97d48` | B0: contratos y tipos |
| `1ea6ce8` | B1–B3: motor, grafo y consultas, oráculo y laboratorio |
| `e51db9a` | B-int: integración y matriz de invariantes |
| `b3086fb` | C: porción vertical (capítulos 1–3) |
| `196c751`, `ecef294`, `67ec30d` | D: capítulos 4–16 y laboratorio |
| `7d3a660` | E: correcciones de R1–R4 |
| `4039438` | E: ronda 2 |
| `68fd498` | E: ronda 3 |
| (este) | Cierre: documentación generada, benchmark de interfaz, regresión e informe |

## Metodología

- **Reparto de modelos** (solicitados; ver [bitacora.md](bitacora.md)):
  - Opus dirigió el gate, la especificación, la integración, las decisiones de invariantes, las revisiones y re-verificaciones (agentes sin modelo explícito, que lo heredan), los commits y este informe.
  - Sonnet coplanificó e implementó B–E, las correcciones, la documentación generada y el benchmark de interfaz.
  - Haiku hizo el inventario del gate.
- **Incidentes de entorno:**
  - el servidor de desarrollo murió dos veces y dejó un bloqueo de Vite huérfano;
  - un agente de correcciones perdió la conexión (ECONNRESET) y se retomó.

  No hubo pérdida de trabajo ni acciones destructivas.
