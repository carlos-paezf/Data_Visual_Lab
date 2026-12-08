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

## Plan del Incremento E (Opus, 2026-12-07)

Inventario Haiku (HEAD `3c286ff`):
- Capítulos: 5/16 disponibles; los capítulos 6–16 son esqueletos.
- Preguntas: 13, todas con `evidence` y `reveals`.
- La interfaz solo usa `scenarioV1` con la política como única variante.
- No tienen interfaz: versiones, gate, esquemas, gobernanza, incidentes, oráculo y escenarios v2/v3.
- Vistas que no existen: comparador de versiones, inspector de contratos, explorador de productos, gobernanza,
  observabilidad y laboratorio con predicción.
- El dominio no tiene generador paramétrico para el laboratorio.

**Decisión:** el orden de capítulos del esqueleto difiere del encargo del director (§29) y omite «Observabilidad y
resiliencia». Prevalece el encargo: 6 Contratos · 7 Quality Gates · 8 Cuarentena · 9 Ingestión incremental ·
10 Evolución de esquemas · 11 Versionado y Time Travel · 12 Reprocesamiento y Backfill · 13 Linaje · 14 Gobernanza ·
15 Observabilidad y resiliencia (incluye publicación atómica e incidentes) · 16 Laboratorio.

Subincrementos:

| Id | Alcance | Propietario de archivos | Dependencia |
|---|---|---|---|
| E0 | Base: orden de capítulos según el encargo; variante → escenario declarativo (registro de escenarios, no solo política); enrutado de vistas por `stage`; contenido y preguntas en módulos por capítulo; corrección de VC-01 | Sonnet E0: `content/`, `state/`, `app/`, `components/` comunes | — |
| E1 | Caps. 6–8: inspector de contratos, visualizador de gates (estricta/parcial/excepción), cuarentena y remediación | Sonnet E1: `components/views/{Contract,Gate,Quarantine}*`, `content/chapters/ch06–08`, preguntas de esos capítulos | E0 |
| E2 | Caps. 9, 11 y 12: idempotencia (420.000, no 440.000), comparador de versiones, Time Travel/rollback/restauración, Backfill, explorador de productos (incluye `ventas_detalle`) | Sonnet E2: `views/{Version,Product,Incremental,Backfill}*`, `ch09`, `ch11`, `ch12` | E0 |
| E3 | Caps. 10, 13, 14 y 15: esquemas, linaje (5 tipos, inferido/confirmado), gobernanza por rol, observabilidad e incidentes I01–I18 | Sonnet E3: `views/{Schema,Lineage,Governance,Observability}*`, `ch10`, `ch13`–`ch15` | E0 |
| E4 | Cap. 16: generador paramétrico con semilla (`domain/lab.ts`, `shared/random`), solicitado/aceptado/efectivo, hipótesis previa, comparación con el oráculo | Sonnet E4: `domain/lab.ts`, `views/Lab*`, `ch16` | E0 |

Criterios transversales de E:
- Cifras derivadas del motor.
- Candado sin fugas (prueba de cada capítulo en `medallion-module`).
- E2E de cada capítulo en Chromium y WebKit con axe a 1280×720.
- Sin importaciones cruzadas.
- Ningún indicador bloqueado o fallido se muestra como 0.

### Verificación independiente de VB-11 (revisor Sonnet sin participación en D)

**VB-11 cerrado en su forma original:** unos 11.300 ataques diferenciales (APPEND contra ejecución desde cero) sin
herencia de aceptados ante configuración incompatible. La idempotencia de v3 se mantiene en 420.000, nunca 440.000.
La mutación de la guarda rompe 2 de 98 pruebas.

**VB-12 (alta, abierto):** con la **misma** configuración, una base `block-all` bloqueada seguida de un incremental
con R09 en APPEND publica 20.000, mientras que la ejecución desde cero queda bloqueada. Pasa lo mismo con
`require-review`. Variante inversa: con `reject-affected` y `rules-v2`, el incremental se bloquea y la ejecución
desde cero publica 360.000. También divergen `gate.decision` (authorized/partial) y `qualityStatus`.

- **Causa raíz (Opus):** en APPEND, las condiciones agregadas del gate se evalúan sobre el delta y no sobre el
  conjunto acumulado; además, se acepta como base un Silver cuya promoción quedó retenida.
- **Corrección decidida:**
  1. Base APPEND legítima = huella compatible + gate Silver `authorized`/`partial` con escritura confirmada; en otro
     caso, reconstrucción completa.
  2. En APPEND, la validación por registro se aplica solo al delta, pero la decisión del gate y `qualityStatus` se
     calculan sobre base más delta.
- Asignada a Sonnet. Requiere una nueva verificación independiente.

### Corrección de VB-12 (Sonnet)

- `silver.ts`: `describeBase` y `SilverBase`; el gate Bronze→Silver usa `decideGate` y `evaluateConditions` sobre lo
  acumulado.
- `pipeline.ts`: la base APPEND exige `gateAdvances(prev.gate)` y un checkpoint de Silver válido. Si el conjunto
  acumulado cambia la suerte de un registro de la base, hay reconstrucción completa; Opus acepta este cierre adicional
  porque está justificado. `sameAsCurrent` también compara `qualityStatus`.
- Regresión: prueba diferencial de 40 casos, los 3 casos del hallazgo y la comparación con el oráculo, que no se
  modificó. Al revertir la parte 1 falla 1 prueba; al revertir la parte 2 fallan 6.
- Cifras 280.000 / 400.000 / 420.000 / 420.000 intactas.

Decisiones de Opus sobre las observaciones:

- **Excepción deliberada al invariante APPEND = ejecución desde cero:** los duplicados de negocio entre lotes en
  APPEND, en los escenarios pedagógicos `scenarioNonIdempotent` y `scenarioOnlyAppendUnprotected` (440.000). Enseñan la
  diferencia append/merge.
- **VB-13 (media):** esa excepción no puede ser silenciosa. El motor debe registrar como evidencia el duplicado de
  negocio entre lotes no detectado, sin cambiar la cifra.
- **VB-14 (alta):** la huella solo registra si las correcciones están activas. Una corrección nueva sobre un registro de
  la base no se reaplica en APPEND. Solución: la huella incluye la identidad versionada de correcciones y del resto de
  insumos versionados; cualquier cambio obliga a reconstruir.
- VB-13 y VB-14 asignados a Sonnet. Después, verificación independiente conjunta de VB-12, VB-13 y VB-14.

### Corrección de VB-13 y VB-14 (Sonnet)

- **VB-14:** la huella incluye la identidad de las correcciones (hash del contenido), el catálogo (versión y hash), las
  concesiones vigentes y caducadas, y la depuración de Bronze por retención. Regresión: diferencial de 20 casos; COR-001
  añadida entre lotes da 340.000 en APPEND, igual que desde cero (antes daba 300.000). Las mutaciones rompen entre 1 y
  11 pruebas cada una.
- **VB-13:** incidente `cross-batch-business-duplicate` (severidad warning, registros, regla y motivo) y métrica
  `crossBatchDuplicates`, `null` en ejecución fallida. No cambia las cifras ni `gate.decision`.
- Corrección de Opus a su propio encargo: `scenarioOnlyAppendUnprotected` da 420.000 (la ingestión idempotente lo
  protege). Solo `scenarioNonIdempotent` da 440.000.
- Aviso para la interfaz: `run.incidents` ya no contiene solo errores; hay que distinguir `severity: 'warning'`.
- Verificación independiente conjunta de VB-12, VB-13 y VB-14 lanzada (revisor Sonnet nuevo).

### E0 integrado (`fad1413`)

- Verificado de forma aislada sobre el dominio commiteado (sin VB-12–14): `tsc` limpio y 944/944. En el árbol completo,
  según el agente: Vitest 1029/1029 y E2E (medallion + library) 96/96 en Chromium y WebKit.
- VC-01 cerrado en interfaz: conectores y nodos neutros bajo el candado, con mutación comprobada. Se encontró y corrigió
  una fuga adicional: el motivo de las métricas decía «blocked».
- Contrato de capítulo y de vista documentado en `content/chapters.ts` y `components/views/index.ts`.
- Opus acepta la dependencia `content → state/scenarios` porque es solo de tipos.

### E1–E4 lanzados en paralelo (modelo solicitado: sonnet)

E1 caps. 6–8 · E2 caps. 9, 11, 12 · E3 caps. 10, 13–15 · E4 cap. 16 con `domain/lab.ts` y `labReference.ts`.
Archivo compartido: solo `components/views/index.ts`, con una edición atómica al final de cada agente. El dominio de
VB-12–14 sigue sin commit hasta el veredicto del revisor independiente.

### Verificación independiente conjunta de VB-12, VB-13 y VB-14 (revisor Sonnet nuevo)

- Batería: 5000 cadenas aleatorias (19.998 ejecuciones; 15.959 comparaciones con la ejecución desde cero), 15.829
  comparaciones con el oráculo, 200.000 conjuntos de correcciones sin colisiones y 15 mutaciones. Contra el HEAD
  anterior, la misma batería detecta 1605 divergencias en 2000 cadenas; contra el código corregido, 0 sin explicar.
- **VB-12: CERRADO. VB-14: CERRADO.**
- **VB-13: RESIDUO N1 (media).** La evidencia del duplicado entre lotes es de ejecución, no de estado: el Silver
  inflado persiste y las ejecuciones posteriores no muestran incidente ni métrica. Corrección prevista: persistir
  `crossBatchDuplicates` en la versión de Silver y derivarlo de `prev.rows`.
- **N2 (baja):** la identidad del conjunto de correcciones no depende del orden, pero su efecto sí. Solo se alcanza
  construyendo el estado a mano. La huella debe usar el orden de llegada.
- **N3 (baja, preexistente):** un `recordId` repetido entre entregas hace que el gate rechace las dos filas. La ingesta
  debe rechazar técnicamente, con evidencia, un `recordId` ya existente con otro payload.
- Rendimiento: incremental +100 sobre una base de 5000 tarda 94–166 ms (desde cero, unos 2,1 s), con coste lineal.
- Mutaciones supervivientes: defensas redundantes sin contraejemplo. Se registran.
- N1, N2 y N3 quedan pendientes hasta que terminen E1–E4, porque tocan `pipeline`, `silver` e `ingest`, que esos
  agentes consumen.
