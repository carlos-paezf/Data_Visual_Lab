# Informe final · Fase 7: Full Load, carga incremental y Change Data Capture

Fecha: 2026-12-09. Dirección técnica: Opus. Sin push: todos los commits son locales (histórico, al cierre).

> Estado vigente (2026-12-09, posterior al cierre): el commit `1a72bd7` se publicó en `origin/main` tras autorización expresa del director; la afirmación «sin push» describe el estado al cierre de la fase.

## Veredicto

**GO.** El sexto simulador (`change-data-capture`) está completo, verificado y documentado. Las limitaciones que
quedan están declaradas y ninguna es bloqueante. **Listo para la Fase 8**, que no se ha iniciado.

## Qué se entregó

- **Puerta F7-G01..G06** cerrada antes de empezar (commit `a8ba5d0`). Incluye el benchmark de interfaz de Medallion,
  la documentación generada con prueba de sincronía, VF-10, los ganchos reales y la corrección del borrado controlado
  con un predicado de clasificación único. Una revisión independiente la verificó.
- **Motor determinista y local** (`domain/`): Full Load (`atomic-replace`, `truncate-insert`, `append`, fallo a mitad
  de carga), carga incremental (cursores por marca temporal, secuencia y cursor compuesto, `strict`/`inclusive`,
  `lookback`, detección de borrados), triggers y CDC por log. El CDC por log cubre:
  - snapshot → log con los modos `consistent-cut`, difuso, `restart` y `resume-without-cut`;
  - `commit-only` y `as-read`;
  - aplicación versionada, ciega y `append`;
  - deduplicación por `eventId` y por posición;
  - límites atómicos o por evento y tres políticas de checkpoint;
  - retención, recuperación y evolución de esquema con cuatro consumidores.

  Las invariantes I1–I19 están en la especificación (Apéndice A).
- **Oráculo independiente** (`domain/reference.ts`, sin importaciones del motor) con reconciliación por clave.
- **Caso normativo:** 4 filas / 280.000 COP → 5 filas / 290.000 COP. Full Load termina en 5 / 290.000; la carga
  incremental sin detección de borrados en 6 / 365.000 (+75.000); CDC en 5 / 290.000. Hay también una variante con
  transacción abortada.
- **20 incidentes reproducibles.** Cada uno tiene activación, evidencia y una recuperación que converge (hay una prueba
  para el catálogo completo).
- **Interfaz:**
  - 16 capítulos con 4 modos y vistas especializadas;
  - diagrama, métricas con `null` y motivo, y código sincronizado;
  - laboratorio que muestra los valores solicitados, aceptados y efectivos, con hipótesis;
  - evaluación sin fugas, con enmascarado bajo candado y prueba de fugas por capítulo;
  - accesibilidad verificada con axe.
- **Documentación:** 31 documentos en `docs/change-data-capture/` (índice en [README.md](README.md)). Los documentos
  generales también se actualizaron.

## Calidad y verificación

- **Revisiones independientes:** R1 Data Engineering (Sonnet), R2 Sistemas distribuidos (Sonnet), R3 Frontend y
  pedagogía (Sonnet) y R4 QA adversarial (Opus). Detectaron 4 hallazgos altos: snapshot reiniciado que perdía un
  borrado, ciclo de re-snapshot sin fin, marca superpuesta al importe y maquetación a 1280×720.
- **Verificación de las correcciones:** las verificaron los revisores originales con sondas propias. El fuzz
  diferencial de 7.000 corridas terminó sin divergencias ocultas. Detalle en [hallazgos.md](hallazgos.md).
- **Regresión final** ([regresion.md](regresion.md)):
  - `tsc` sin errores y Vitest con 59 archivos / 1.787 pruebas;
  - Playwright de los 6 simuladores en Chromium y WebKit: 3.288 aprobadas, 3 omitidas y 5 fallidas en la ejecución original durante ediciones concurrentes, que quedaron aprobadas al repetirse aisladas (no es una ejecución limpia de una sola pasada);
  - los E2E de CDC sobre el código final: 1.180;
  - build de producción con la CSP, sin ganchos ni fixtures y sin peticiones externas;
  - `npm audit` completo y de producción con 0 vulnerabilidades.
- **Rendimiento** ([benchmarks.md](benchmarks.md)): la capacidad oficial es de 5.000 operaciones en motor e interfaz
  (≤ 0,29 s, long task máx. 268 ms, «Ejecutando…» visible antes). La experimental es de 10.000 (0,8–1,0 s). Cambiar de
  capítulo o de variante tarda ≤ 26 ms. El paquete del módulo CDC pesa 543.599 B (≈ 152 kB gzip).

## Limitaciones vigentes

Detalle en [limitaciones.md](limitaciones.md).

- **Navegadores:** Firefox no se ha verificado porque no arranca en este entorno.
- **Capacidad oficial con poco margen:** a 5.000 operaciones el margen es de ≈ 10 % sobre el umbral de 300 ms. A
  10.000 la página se bloquea hasta ~1 s (cálculo síncrono, sin Web Worker).
- **Simplificaciones del modelo:**
  - retención como ventana fija, distinta de un slot de PostgreSQL;
  - listados SQL ilustrativos;
  - cobertura académica **inferida**, porque no hay programa de la asignatura en el repositorio.
- **Hallazgos menores aceptados o diferidos:**
  - R3-06: cifras repetidas en el capítulo 9;
  - R3-08: 11,9 px con A− 0,85;
  - R4-04: números mayores que el entero seguro.
- **Pruebas:** los umbrales de tiempo de algunas pruebas son sensibles a la carga paralela; se observaron timeouts
  ocasionales de `cdc-module` que pasan al repetir.

## Commits de la fase

| Commit | Contenido |
|---|---|
| `a8ba5d0` | Puerta F7-G01..G06 |
| `aa5654c` | Incremento B: motor, oráculo y pruebas de dominio |
| `18c2261` | Incremento C: experiencia vertical, capítulos 1 y 2 |
| `3477efe` | Incrementos D y E: capítulos 3–16, laboratorio, enmascarado e integración |
| `c418dd2` | Glosario de los capítulos 3–16 (debió ir en `3477efe`) |
| `6f4d4ae` | Correcciones R1–R4 con regresiones |
| (este) | Cierre: benchmark, incidentes 6 y 19, documentación, regresión e informe |

## Metodología

- **Reparto de modelos:** Opus dirigió la especificación, las causas raíz, las decisiones, la integración, los
  commits y R4. Sonnet implementó y se encargó de R1–R3. Haiku hizo el inventario de referencias desactualizadas de la puerta (F7-G04/G06).
  Cada modelo se registró tal como se solicitó.
- **Excepciones de Opus:** un ajuste de una línea en la prueba de extensibilidad, el umbral de la prueba R4-05 y una
  aserción E2E con el texto de capacidad anterior. Todas están registradas en la [bitácora](bitacora.md).
