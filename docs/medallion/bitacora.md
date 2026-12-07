# Bitácora de la Fase 6 — Arquitectura Medallion

Protocolo: [metodologia-agentes.md](../metodologia-agentes.md). Especificación y diseño:
[especificacion.md](especificacion.md).

## Estado recuperable

- **Último commit estable:** `3328c1a` (motor de dominio v1). `origin/main` sigue en `a07b949`: nada publicado.
- **Incremento actual:** B (corrección de la excepción autorizada) en paralelo con C (experiencia vertical).
- **Siguiente paso exacto:** validar la corrección de concesiones de excepción (escenario `scenarioException`: 320.000)
  y el Incremento C (recorrido del capítulo 4, catálogo `available`, E2E en Chromium y WebKit).

## Plan vigente

| Incremento | Contenido | Responsable | Estado |
|---|---|---|---|
| A | Inventario, gate VF-01, especificación y diseño del dominio, metodología | Haiku, revisor Sonnet, Opus | Completado |
| A′ | Extracción de `mulberry32` a `src/shared/random/rng.ts` con valores dorados | Sonnet | Completado (`1055693`) |
| B | Motor de dominio (v1–v3, reintento, versiones, linaje, métricas, oráculo) y pruebas | Sonnet | Completado (`3328c1a`); corrección de excepciones en curso |
| C | Experiencia vertical con `SimulationShell` (capítulos 1–5 recorribles) | Sonnet; valida Opus | En curso |
| D | Versionado, reprocesamiento, idempotencia, esquemas, cuarentena, linaje, incidentes | Sonnet; diseño Opus | Pendiente |
| E | Capítulos 6–16, vistas especializadas, laboratorio, preguntas | Sonnet; cobertura Haiku | Pendiente |
| F | Revisiones R1–R4, correcciones, regresión, benchmarks, documentación, informe | Revisores, Sonnet, Haiku, Opus | Pendiente |

## Registro

### Incremento A

- **Contexto (Haiku, modelo solicitado: haiku):** inventario de núcleo, catálogo, contratos, pruebas, benchmarks y
  documentos. Hallazgo: hay **cuatro** copias de `mulberry32` (BvS, ETL, DQ, IvF), no tres como decían
  `preparacion-medallion.md` y `limitaciones-y-evolucion.md`. Opus comprobó que son idénticas bit a bit (el
  saneamiento de DQ, `Math.trunc` y luego `>>> 0`, da la misma semilla que `>>> 0` para cualquier número).
- **Estado Git inicial:** `main`, HEAD = `origin/main` = `a07b949`, árbol limpio.
- **Gate VF-01 (revisor independiente, modelo solicitado: sonnet):** **cerrado**. Chromium y WebKit; 1280×720,
  1366×768 y 1920×1080; capítulos 1, 8, 12, 13 y 15; Presentación y Exploración. El bloque Estimado entra completo en
  su contenedor en las 60 combinaciones; foco y escala extrema correctos. Nuevo hallazgo preexistente **VF-10**
  (panel docente sobre las métricas a 1920×1080 en Exploración), diferido a la regresión final. El spec de
  verificación era temporal y no se conservó.
- **Decisiones de Opus:** dominio y contratos en [especificacion.md](especificacion.md); extraer el PRNG a `shared`;
  no extraer `PlanDiagram` ni la vista de linaje por ahora; los agentes no hacen commits.

### Incremento A′ — PRNG compartido (Sonnet, modelo solicitado: sonnet)

`src/shared/random/rng.ts` (`mulberry32`, `createRng`, `deriveSeed`); las cuatro copias eliminadas; el `rng.ts` de DQ
queda como reexport. `tests/shared-random.test.ts` fija valores dorados capturados antes del cambio y el hash de la
salida de los cuatro generadores. Validación de Opus: diff revisado; typecheck; 5 suites afectadas 97/97; suite
completa 680/680 (informe del agente). Commit `1055693`. Pendiente: regresión E2E de los cuatro simuladores en el
cierre.

### Incremento B — motor de dominio (Sonnet, modelo solicitado: sonnet)

`src/simulations/medallion/domain/` (14 archivos, ~2.300 líneas) y 61 pruebas en tres archivos. Suite completa
741/741, typecheck limpio. Resultados: v1 4/3/1 y 280.000 (promedio 70.000, 3 filas de ciudad); v2 6/1/1 y 400.000
con `@1` intacto; v3 420.000; reintento idempotente 420.000 (`unchanged`, dos recepciones); sin idempotencia y con
APPEND 440.000; fallo de publicación conserva `@1`; política estricta bloquea con indicadores `null`. El oráculo
coincide con el motor en v1–v3, cinco políticas y 200 casos aleatorios; una prueba exige que solo importe datos y
tipos. Commit `3328c1a`.

Decisiones validadas por Opus: política por gate (registro en bronze→silver, conjunto en silver→gold y gold→consumo);
dedupe estructural previo a la validación; cada candidato consume número de versión y uno idéntico a lo publicado
no crea versión (`unchanged`); APPEND solo afecta a incremental y reintento; Bronze solo exige presencia de campos;
retención con manifiestos conservados y aristas de linaje `confirmed: false`; condiciones de contrato como listas
declarativas; numeración de eventos EV-0001…EV-0009.

**Decisión rechazada (hallazgo D-B1, alta):** la excepción autorizada era general (promovía cualquier incumplimiento,
incluida la venta negativa, y llevaba v1 a 395.000). Plan correctivo de Opus: concesiones explícitas
(`ExceptionGrant` por gate, regla y registro), sin excepción para problemas estructurales ni para la regla de no
negativos, `qualityStatus: 'with-exceptions'` y recuento de contribuyentes exceptuados; escenario
`scenarioException` (concesión para R06) → 320.000. En implementación por el mismo ingeniero; requiere verificación
independiente posterior.

### Verificación independiente de D-B1 y sondeo adversarial temprano (revisor Sonnet, modelo solicitado: sonnet)

D-B1 **resuelto** (`75faf86`): concesiones por par (registro, regla) y gate; no negativos y problemas estructurales
no exceptuables; `scenarioException` 320.000; 700 casos aleatorios en los que motor y oráculo coinciden.
Hallazgos nuevos:

| Id | Severidad | Hallazgo | Causa raíz (Opus) | Estado |
|---|---|---|---|---|
| VB-01 | Alta | Un reintento tras fallo de publicación reutiliza un Silver construido con otra política y elude `block-all` (publica 280.000) | La reanudación no compara la configuración del checkpoint con la del reintento | En corrección: huella de configuración por checkpoint; si difiere, reproceso desde Bronze registrado |
| VB-07 | Media | Condición de conjunto exceptuada en silver→gold no marca Gold `with-exceptions` | `withExceptions` no mira los checks de silver→gold | En corrección |
| VB-03 / VB-04 | Media / baja | Nombres heredados de `Object.prototype` en campos o umbrales hacen lanzar al motor o validan como existentes | Búsquedas con `in` / índice sobre objetos con prototipo | En corrección |
| VB-05 | Media | `at` sin validar (NaN, Infinity, retroceso que revive concesiones caducadas) | Falta de validación del reloj | En corrección |
| VB-08 / VB-09 / VB-10 | Baja | Getters o Proxy hostiles lanzan; se congelan objetos del llamador; `policy` y `kind` sin validar | Validación incompleta de la petición | En corrección |
| VB-02 | Informativa | Retención 0 y reintento: cierra por el lado seguro | Misma raíz que VB-01 | Cubierto por VB-01 |

El archivo de pruebas del revisor pasa a ser regresión permanente (`tests/medallion-adversarial.test.ts`). VB-01
requiere verificación independiente posterior.

## Limitaciones aceptadas heredadas

Firefox bloqueado en el entorno local; lectores de pantalla sin validación manual; proyector físico no evaluado;
deuda baja de IvF; imports dinámicos de pruebas sin inestabilidad reproducida.
