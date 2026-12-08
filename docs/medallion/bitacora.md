# Bitácora de la Fase 6 — Arquitectura Medallion

Protocolo: [metodologia-agentes.md](../metodologia-agentes.md). Especificación y diseño:
[especificacion.md](especificacion.md).

## Estado recuperable

- **Último commit estable:** commit de interfaz del Incremento C (ver historial; dominio D en `1410801`). `origin/main` sigue en `a07b949`: nada publicado.
- **Incremento actual:** C y D integrados; pendiente verificación independiente de VB-11, después Incremento E.
- **Siguiente paso exacto:** verificación independiente de VB-11 (revisor Sonnet que no participó en D) y plan del
  Incremento E (capítulos 6–16, VC-01, vistas especializadas, laboratorio, preguntas).

## Plan vigente

| Incremento | Contenido | Responsable | Estado |
|---|---|---|---|
| A | Inventario, gate VF-01, especificación y diseño del dominio, metodología | Haiku, revisor Sonnet, Opus | Completado |
| A′ | Extracción de `mulberry32` a `src/shared/random/rng.ts` con valores dorados | Sonnet | Completado (`1055693`) |
| B | Motor de dominio (v1–v3, reintento, versiones, linaje, métricas, oráculo) y pruebas | Sonnet | Completado (`3328c1a`); corrección de excepciones en curso |
| C | Experiencia vertical con `SimulationShell` (capítulos 1–5 recorribles) | Sonnet; valida Opus | Completado |
| D | Esquemas, gobernanza, incidentes, Backfill, rollback, reglas v2 (dominio) | Sonnet; diseño Opus | Completado (`1410801`); VB-11 pendiente de verificación independiente |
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

### Verificación del residuo (`7d49b5f`, mismo revisor independiente)

VB-02, VB-03, VB-04, VB-05, VB-07, VB-08, VB-09 y VB-10 **cerrados**. VB-01 cerrado en modo `merge`: todo cambio aislado
de configuración fuerza el reproceso y coincide con una ejecución desde cero (31 ataques a la huella). Residuo
**VB-11 (alta)**: en `silverWriteMode: 'append'` el reintento incompatible toma como base el Silver de la ejecución
fallida y hereda sus aceptados (block-all publica 280.000). Causa raíz (Opus): la base de APPEND solo es legítima si
su huella coincide con la actual excluida la parte `bronze`; si no, reconstrucción completa. Asignado al Incremento D
como primera tarea; requiere nueva verificación independiente.

### Incremento D — lanzado (Sonnet, modelo solicitado: sonnet)

VB-11 y diseño del anexo D de la especificación: gobernanza, esquemas, incidentes I01–I18, Backfill, rollback y
reglas v2.

### Interrupción por cambio de sesión (2026-12-07)

El director detuvo la ejecución para continuar en una sesión nueva. Los agentes C (interfaz, capítulos 1–5) y D
(VB-11 + anexo D) se detuvieron a mitad de trabajo. Su trabajo **no está validado ni confirmado**:

- HEAD local `7d49b5f`; `origin/main` sigue en `a07b949` (sin push).
- Cambios sin commit de D: `domain/{contracts,gate,gold,index,ingest,pipeline,reference,rules,scenario,silver,types,versions}.ts`,
  nuevos `domain/{classification,governance,incidents,schema}.ts`, `tests/medallion-incidents.test.ts`,
  `tests/medallion-adversarial.test.ts`, `tests/medallion-units.test.ts`. D dejó una edición a medio aplicar, así que
  hay que revisar que compile.
- Cambios sin commit de C: `app/`, `components/`, `content/`, `state/`, `styles/`, `index.ts`, `domain/code.ts`,
  `src/platform/catalog.ts`, `src/shared/glossary/glossary.ts`, `docs/glosario.md`, `e2e/library.spec.ts`,
  `tests/{extensibility,platform,medallion-module}.test.ts`. C iba a ejecutar typecheck y Vitest.

Para reanudar:

1. Ejecutar `npm run typecheck` y `npm test`.
2. Terminar o relanzar C y D sobre el estado actual.
3. Hacer commit local de dominio e interfaz por separado.
4. Verificar VB-11 de forma independiente.
5. Seguir con los Incrementos E y F.

### Reanudación (2026-12-07, sesión nueva dirigida por Opus)

Estado observado sobre el árbol sin commit: `tsc` con 4 errores (solo en pruebas); Vitest 877 aprobadas y 9 fallidas
(34 archivos). Fallas: `medallion-module` (5, `ReferenceError: stage`, defecto de prueba) y `medallion-incidents`
(I01, I02, I15, cadena I10→I12).
Hipótesis de Opus para I01: faltan 55.000 (R08/T007, el registro truncado), por lo que la idempotencia probablemente
cuenta la recepción fallida como evento persistido y descarta la reentrega íntegra.

Relanzados en paralelo, con propiedad de archivos disjunta (modelo solicitado: sonnet; no verificable desde la sesión):

- **D′**: `domain/**` (salvo `code.ts`) y pruebas de dominio. Clasifica y corrige las 4 fallas, confirma VB-11 con
  regresión y completa los huecos del anexo D.
- **C′**: `app/`, `components/`, `content/`, `state/`, `styles/`, `index.ts`, `domain/code.ts`, catálogo, glosario,
  `e2e/` y `tests/{extensibility,platform,medallion-module}`. Corrige la prueba del candado y verifica los capítulos 1–5
  con E2E en Chromium y WebKit.

### Resultado de D′ (validado por Opus)

- I01/I02: la hipótesis de Opus **no se confirmó**. La idempotencia solo cuenta recepciones `persisted`. La causa raíz
  era que `retryOf` (`incidents.ts`) vaciaba `deliveries`, de modo que la reentrega no entregaba nada. Es un defecto del
  producto y está corregido; la regresión exige recepciones `['parse-error','persisted']` para EV-0005.
- I15: defecto de prueba. Según la spec §4, v2 tiene 6 válidas, así que el diff correcto es 6→5 y 400.000→360.000.
- Cadena I10→I12: la prueba interpretaba mal el requisito. El candidato fallido de I12 consume @2 y el éxito publica
  @3.
- VB-11: ya estaba implementado (`appendBaseCompatible`). Tiene regresión nueva en `medallion-adversarial.test.ts`,
  con prueba de mutación (sin la guarda, fallan 2 pruebas). Queda pendiente la verificación independiente.
- Anexo D: implementado, pero sin pruebas de D.1, D.2, D.4, D.5 ni del oráculo con rules-v2. Se añadieron
  34 pruebas en `tests/medallion-governance.test.ts`.
- Vitest completo: 35 archivos y 924 aprobadas; `tsc` limpio.

Decisiones de Opus sobre las dudas planteadas:

1. **D.2 y `canal`:** cada cambio de esquema se evalúa contra la versión del contrato **anterior** al cambio, es decir,
   el esquema base sin `canal`. `C-INGESTA-BRONZE` v1 conserva `canal` opcional porque lo necesita I14. La interfaz debe
   mostrar explícitamente contra qué versión se evalúa.
2. **Renombrar `cliente`:** el ejemplo tiene dos variantes obligatorias, con alias (migración) y con consumidor sin
   alias (bloqueante). Las dos se muestran en el capítulo 10.
3. **Numeración de versiones:** los candidatos `failed` o `blocked` consumen número de versión. Las versiones no se
   borran ni se renumeran. Es una decisión normativa que la interfaz debe reflejar.
4. **Clasificación de `cliente`:** `internal` es aceptable porque es un código opaco ficticio (C01). Los atributos
   personales siguen siendo `restricted`. Es una decisión del escenario, no un principio general, y se declara así en
   el capítulo 14.

Commit de dominio `1410801`, verificado de forma aislada en un worktree temporal: `tsc` limpio y 904/904.

### Resultado de C′ (validado por Opus)

- La prueba del candado tenía defectos propios (`stage` indefinida y aserciones sin efecto) y no cubría las pestañas
  Registro e Historial. Se reescribió más estricta, con coincidencia por palabra completa y 5 capítulos × todas las
  posiciones.
- El total de Gold ahora se rotula como «resumen derivado», no como una fila más.
- Se corrigieron los avisos `label-content-name-mismatch` de axe en los nodos y las fichas.
- `e2e/medallion.spec.ts` (nuevo): recorrido de los capítulos 1–5 con cifras tomadas del motor, candado y axe a
  1280×720 en 15 vistas. Con `library.spec.ts` suman 60/60 en Chromium y WebKit.
- Árbol completo: `tsc` limpio; Vitest 35 archivos y 924/924.

Decisiones de Opus:

- Los comentarios estáticos con identificadores de regla en `CodePane` son documentación: no cambian con la posición
  ni con el resultado, así que no filtran la respuesta. Se mantienen.
- **VC-01 (media, abierto):** bajo el candado, un conector `passed` se distingue de uno bloqueado, que se muestra
  `idle`. En escenarios con bloqueo eso revela el resultado. Corrección asignada al Incremento E: bajo el candado, todo
  conector se muestra neutro salvo que su estado sea evidencia declarada.

## Limitaciones aceptadas heredadas

Firefox bloqueado en el entorno local; lectores de pantalla sin validación manual; proyector físico no evaluado;
deuda baja de IvF; imports dinámicos de pruebas sin inestabilidad reproducida.
