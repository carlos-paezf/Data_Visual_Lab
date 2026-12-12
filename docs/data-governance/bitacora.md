# Bitácora · Fase 10 — Data Governance

Este documento registra cada decisión, ejecución y revisión con su commit exacto. La metodología está en `docs/metodologia-agentes.md`.

## Gate F10 (base `b66b6c0`)

| Punto | Responsable | Resultado |
|---|---|---|
| G01 Publicación | Opus | **Cerrado.** Detalle abajo. |
| G02 Documentación | Sonnet | **Cerrado.** README, `docs/github-pages.md`, `pruebas.md`, `arquitectura.md`, `limitaciones-y-evolucion.md` y `guia-docente.md` reflejan 8 simuladores y 125 capítulos, con las cifras de `b66b6c0` y el estado de publicación. |
| G03 Data Lineage | Sonnet (corrección), Opus (verificación independiente), Opus (dirección) | **Cerrado tras 4 rondas.** Detalle abajo. |
| G04 Regresión | Sonnet (investigación), Opus (revisión) | **Cerrado.** Detalle abajo. |

### G01 Publicación

- El `catalog.json` en vivo declara `app.commit` = `b66b6c0…`, `schemaVersion` 1 y 8 simuladores disponibles. Data Lineage aparece disponible con 16 capítulos y los modos presentation, exploration y evaluation.
- Los workflows «Publicar en GitHub Pages» y «pages build and deployment» terminaron con éxito.
- El sitio sirve el build con la CSP en meta.
- `e2e:pages` contra el sitio en vivo (`DVL_PAGES_URL`) dio 21/22.
  - Falló el test 8 en WebKit: un elemento se desprendió del DOM durante un clic.
  - Al repetirlo 3 veces, pasó 3/3. Lo registro como fallo de red o de entorno.
  - Riesgo menor anotado: posible carrera de re-render en el aviso de enlace.
- **Pendiente del propietario.** No puedo leer el origen configurado en Settings → Pages: la API responde 404 sin credenciales. No bloquea.

### G03 Data Lineage (verificación independiente de V3)

**Ronda 1 (verificación de V3).**
- Cerrados: I7 con copias idénticas y el rendimiento con N = 10 000.
- Se corrigió el recorte silencioso a `MAX_CANDIDATES`: ahora existen `totalCandidates` y `truncated`, y la vista lo indica.
- Hallazgos nuevos:
  - H1, medio: regresión de `68fd498` en `alignRows`. Un borrado más una edición se atribuía a la fila equivocada.
  - H2, medio: la respuesta de q5-2 era visible con el candado activo.
  - H3, bajo: el rango de diacríticos estaba escrito con caracteres literales.

**Ronda 2.** Se reordenó el emparejamiento heurístico. La verificación dio H1 parcial: hubo una regresión nueva al cambiar una clave hacia otra ya existente más adelante. H2 quedó parcial porque la regla dejó de verse en el capítulo 5.

**Ronda 3 (decisión de Opus): abandonar la heurística.**
- La alineación pasa a hacerse por **identidad física**, derivada del registro de operaciones de las épocas. Usa `domain/sourceChanges.ts`, el mismo código de resolución que usa el motor.
- Se añadió `alignment: physical | heuristic | none`.
- Con el candado, `rec:rule` muestra la definición de la regla sin el veredicto.
- Hallazgos nuevos:
  - N1, medio: `unknown` cuando la cadena mezclaba planes.
  - N2, bajo: una versión se asociaba a una época posterior.

**Ronda 4.**
- Se usa un plan de seguimiento único, el de la cadena real.
- Cada versión se asocia a la época que la creó.
- `rec:rule` toma la regla vigente al final de la ejecución.

**Veredicto final de la verificación independiente:** sin hallazgos altos ni medios introducidos o sin resolver.

| Configuración del fuzz | Errores, ronda 4 | Errores, `b66b6c0` |
|---|---|---|
| Original, 200 semillas | 0 | 47 |
| Dimensión deduplicada | 0 | 126 |

- Ninguna disposición queda en `unknown`.
- Las 17 variantes publicadas dan una salida idéntica a la de `b66b6c0`.

**Limitaciones aceptadas** (en `docs/data-lineage/limitaciones.md`):
- N3, medio y anterior al gate: falta la multiplicidad del join en el «antes» de las candidatas ausentes cuando la dimensión duplicada no se deduplica.
- N4, bajo y latente: la regla del inspector durante la reproducción paso a paso.

**Pruebas:** `dl-g03-rootcause-truncation`, `dl-g03-align` y `dl-g03-physical`. Esta última incluye un oráculo físico propio, 2 fuzz de 200 semillas y mutaciones.

### G04 Contraste en WebKit

- **Causa:** axe mide la tarjeta de pregunta a mitad de su fundido de entrada (`shell-rise`, 0,2 s). Mezcla el color con la opacidad, que en ese momento vale 0,36–0,52. En reposo no hay violaciones.
- **Corrección en la prueba, no en las aserciones:** se añadió `settleAnimations(page)` en `e2e/helpers.ts` y se usa en `e2e/dq.spec.ts` antes de `analyze()`.
- **Resultados:** WebKit con `--repeat-each=5` dio 5/5. En Chromium y WebKit, axe 3840/1280 dio 158/158.
- **Riesgo latente:** otros specs con axe usan esperas fijas. Se adoptará `settleAnimations` en `e2e/dg.spec.ts`.

### Ejecuciones del gate (árbol de trabajo sobre `b66b6c0`)

- `npx tsc --noEmit -p .`: 0 errores.
- `npx vitest run`: 166 archivos, 4060 pruebas superadas y 1 `todo` (N3).
- N3 de `data-lineage` y `data-quality` en Chromium y WebKit, con 4 workers, sobre el árbol congelado: **OK**.
  - Vitest: 4060 aprobadas y 1 `todo`.
  - Playwright: 686 aprobadas, 2 omitidas, 0 fallidas y 0 *flaky*, en 7,6 min.
  - Resumen: `regresion-out/n3-b66b6c09-20261211-031310/resumen.md`.

## Incremento A — Especificación

- **Borrador:** escrito por Opus.
- **Coplanificación:** Sonnet hizo una revisión crítica y encontró 8 defectos de la matriz y de la política. Dos de ellos fueron:
  - M09 era imposible de cumplir.
  - M19 en v2 no ejercitaba la diferenciación.
- **Resultado:** las resoluciones están en el Apéndice A de `especificacion.md`. La matriz queda en 32 casos (M01–M28, más M12b, M17a/b, M19c y M22b) y los invariantes en I1–I19.
- **Decisión de Opus:** se modela la cuarentena del titular que tiene una supresión pendiente.
- **Inventario de Haiku:** listas fijas que hay que actualizar, núcleo compartido, glosario y escenarios previos.
- **Ley 1581 de 2012:** verificada en la fuente oficial del Senado; ver §21.
- **Decreto 1377 de 2013:** no verificado (error TLS). No se cita.

## Incremento B — Motor, PDP, PEP, oráculo, ciclo de vida y auditoría

Todas las fechas son de 2026-12-10 y 2026-12-11. Los commits son los de la rama `main`.

| Línea | Commit | Qué entregó |
|---|---|---|
| B0 | `16da000`, `42ab898` | Contratos y tipos, identificadores, límites, escenario sintético, políticas v1 y v2, la matriz normativa (32 casos) y las pruebas de importación. Después: `DecisionContext`, `shape.ts` (usos) y las unidades de supresión de M14 (A.13) |
| B1 a B4 | `599dc1d` | PDP (`policy/`), PEP y consultas (`enforce/`, `query/`), oráculo independiente (`reference.ts`), autorizaciones, excepciones y ciclo de vida, en archivos disjuntos y con las dependencias inyectadas |
| B5 y B-int | `5d29627` | `runScenario`, auditoría encadenada, impacto, 10 incidentes, métricas y la prueba tripartita matriz ↔ motor ↔ oráculo |
| Resoluciones | `80b6746` | A.14 a A.16: razones de un DENY, alcance del uso indirecto, proyección sintética de D-FINALIDAD y prueba tripartita sin exclusiones |

- B1 y el oráculo (B3) detectaron cada uno por su cuenta la incoherencia de M09 y M11a: se resolvió en A.14.
- El mutante `sortOriginal` sobrevive a la matriz tripartita y lo mata la prueba metamórfica I19: riesgo aceptado (A.15).

## Incremento C — Corte vertical

`b219e4c`: capítulo 1, vista `engine`, tarjeta de solicitud, modos (`presentation`, `exploration`, `evaluation`), candado de evaluación y enlace profundo (`links.ts`, `state/linkBinding.ts`). Dejó establecido el patrón que D1 a D4 imitaron (`content/chapters/ch01.ts`, `components/views/EngineView.tsx`).

## Incremento D — Capítulos, vistas y laboratorio

| Línea | Commit | Qué entregó |
|---|---|---|
| D0 | `c69c533` | Andamiaje autoregistrado: capítulos, vistas, modelos, estilos y glosario se registran solos ([incremento-d.md](incremento-d.md)) |
| D1 a D4 | `3943ae3` | Capítulos 2 a 16, 11 vistas, laboratorio con oráculo y cinco actividades por rol, incidentes en la interfaz y benchmarks (`bench/dg-engine.bench.ts`, `scripts/bench-dg-ui.mjs`) |
| Integración (A.17) | `627a486` | El lote oficial pasó de 30,4 s a entre 4,0 y 4,3 s con huellas de ejecución idénticas; Gold se recalcula por linaje tras una supresión; el detector del incidente 10 ya no cuenta las entregas desde caché; el auditor del laboratorio usa el detector real |

El objetivo de §18 (menos de 1 s para el lote oficial) **no se alcanzó** y se documenta como limitación con su causa ([limitaciones.md](limitaciones.md)).

## Incremento E1 — Publicación, estimador y documentación

Base `627a486`. Sin commits ni push; sin cambios en la configuración de GitHub.

**1. Pages (A.8).**
- `e2e-pages/pages.spec.ts` ya no enumera identificadores (`s.id === 'data-lineage'` y `s.id === 'data-governance'` eliminadas) y `catalog.json` mantiene `schemaVersion` 1 sin cambios en `build-catalog.mjs` ni en `public-catalog.ts`.
- **La regla literal de A.8 no es sostenible.** «Si el último capítulo es un laboratorio, los modos son presentation, exploration y evaluation» falla para siete de los nueve módulos publicados: tienen un capítulo final «Laboratorio» y a la vez el modo `laboratory`, y el catálogo expone el título del capítulo pero nada que distinga ambos casos. Para no cambiar el contrato se aplicó la parte que sí se deduce: sin el modo `laboratory`, el último capítulo debe ser un laboratorio (`/laboratorio/i`) y los modos son los tres restantes; con él, los cuatro. Consecuencia: la prueba no detecta un módulo que pierda el modo `laboratory` por error. Registrado en [limitaciones.md](limitaciones.md). Si se quiere la derivación completa hay que ampliar el contrato público (por ejemplo, un campo por capítulo que lo marque como laboratorio), lo que queda fuera de la fase.

**2. Estimador del laboratorio (§18).**
- `LAB_COST_COEFFICIENTS` seguía calibrado con cifras anteriores a la optimización de `627a486`. Se midió con `bench-dg-ui` (Chromium y WebKit) y con Node, con el estimador desactivado a propósito para llegar a lotes que antes se rechazaban (`bench-results/dg-ui-calibracion.json` y `dg-ui-calibracion-reglas.json`).
- Resultado: el motor bajó a 0,4 ms por solicitud con 50 titulares; el **oráculo no cambió y domina** el costo. Coeficientes nuevos: `a = 0,4`, `b = 0,0005`, `d = 0,6`, `e = 0,000063`, `r = 0,008`, `diff = 1,5` y `browser = 1,5` (antes `a = 1,35`, `b = 0,0033`, `d = 0,3`, `e = 0,000045` y `browser = 2,1`).
- `LAB_UI_CAPACITY` pasa de 200 titulares, 500 solicitudes y 50 reglas a **400 titulares, 500 solicitudes y 50 reglas**. Cada tope está respaldado por un lote aceptado y medido en `bench-results/dg-ui-produccion.json`.
- `scripts/bench-dg-ui.mjs` acepta ahora reglas y diferenciación por lote (`200x300x50d`) y su lista por omisión mide los bordes de la capacidad; antes solo medía 24 reglas sin diferenciación, así que el tope de 50 reglas no estaba medido.
- `tests/dg-d4-lab.test.ts` comprueba que cada lote medido coincide con el estimador vigente (mismo costo estimado, aceptado o rechazado, tiempo real por debajo del límite de rechazo y cero diferencias con el oráculo) y que cada tope sigue cubierto. `e2e/dg-d4.spec.ts` comprueba el bloqueo en 401 titulares y en 501 solicitudes.

**3. Documentación.** Nuevos en esta carpeta: `arquitectura.md`, `limitaciones.md`, `guia-docente.md`, `banco-preguntas.md`, `incidentes.md` y `pruebas.md`; los tres primeros de contenido y los demás generados o con zona generada desde el código. En los documentos generales (README, `docs/arquitectura.md`, `docs/guia-docente.md`, `docs/pruebas.md`, `docs/github-pages.md`) se añadió Data Governance con cambios mínimos.

**4. `tests/dg-docs.test.ts`.** Regenerar con `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts` (nunca en CI). Comprueba que los documentos generados están al día (preguntas, incidentes, glosario, matriz y rendimiento), que no hay afirmaciones prohibidas en forma afirmativa («cumple la ley», «certifica», «garantiza la privacidad», «anonimiza») ni en los documentos ni en los textos del simulador, y que las referencias a la Ley 1581 de 2012 coinciden con §21.

**Hallazgos de la documentación** (sin corregir; fuera del alcance de E1):
- El incidente 9 (`indirect-exposure`) no lo activa ninguna vista de la interfaz; solo lo ejercitan las pruebas del dominio.
- `ImpactReport.exceptionsToReview` queda vacío con los datos canónicos en todos los capítulos y en el comité del laboratorio.

### Incremento E2 — Revisiones independientes R1–R4 y correcciones

Cuatro revisores independientes (sin acceso a las conclusiones del director) revisaron `b4561cb`:

| Revisión | Dimensión | Crítico | Alto | Medio | Bajo |
|---|---|---:|---:|---:|---:|
| R1 | Motor y semántica | 1 | 4 | 2 | 4 |
| R2 | Fugas, candado y seguridad | 1 | 1 | 1 | 4 |
| R3 | Rigor pedagógico y normativo (Ley 1581 de 2012 verificada en secretariasenado.gov.co) | 1 | 6 | 9 | varios |
| R4 | Accesibilidad, experiencia, integración y veracidad | 0 | 0 | 6 | 6 |

Hallazgos principales: una supresión denegada que dejaba unidades programadas (R1); D-FINALIDAD esquivable con `groupBy` (R1); alcance de la autorización sin efecto en columnas y usos, contra I2 (R1); la vista del motor revelaba la solución del capítulo 16 bajo el candado (R2); el capítulo 4 presentaba como camino gobernado una excepción que solo funcionaba por el incidente 4 (R3); el motor rotulado como «gobernanza» (R3); tres preguntas con respuestas falsas (R3).

Resolución normativa en A.18. Correcciones en tres líneas con archivos disjuntos: motor y oráculo (F1), contenido y glosario (F2), interfaz y pruebas E2E (F3). El fuzz tripartito pasó de generar solo lecturas a cubrir supresiones, catálogo, autorizaciones acotadas, agrupaciones y empates de `(t, seq)`; F1 lo relajó durante la corrección y el director exigió restaurar la comparación estricta, lo que destapó seis divergencias más (cinco del oráculo, una del motor), ya resueltas. 600 semillas sin diferencias. Huellas: 24 de 106 cambiaron, todas explicadas (catálogo de Gold, auditoría del ciclo de vida seudonimizada y textos de los capítulos 4 y 5); ningún resultado, razón ni unidad de la matriz cambió.

Desviación aceptada: las vistas distintas del motor y del comparador no se animan por fases (A.18, `limitaciones.md`).

Validación tras integrar: `tsc` 0; Vitest completo 208 archivos, 5141 pasadas y 2 `todo`.

## Reparto efectivo de trabajo

| Modelo | Trabajo |
|---|---|
| Opus | G01, diagnóstico y dirección de G03, verificación independiente de G03 (4 rondas), especificación y decisiones del Apéndice A |
| Sonnet | G02, correcciones de G03 (4 rondas), G04 y coplanificación |
| Haiku | Inventario para la especificación |

## Cierre — Regresión N5 e informe final

- **Primer intento de N5 sobre `375192b`.** Falló con 2553 fallos de Playwright: 1934 timeouts y 538 «Could not connect to server», casi todos en specs de CDC, Medallion y WLL. Causa: `scripts/regresion.mjs` reutiliza el servidor de desarrollo del puerto 5173. Con `DVL_E2E_PORT=5183` los specs reejecutados pasaron.
- **Defecto real que destapó ese intento.** El smoke N1 suponía que siempre se puede avanzar, y el capítulo 1 se abre en la última fase (`opens: 'end'`). Ahora retrocede en ese caso (`5cc9792`).
- **N5 sobre `5cc9792`, con servidor aislado:**
  - `tsc` limpio;
  - Vitest 5141 aprobadas y 2 omitidas;
  - Playwright 4520 aprobadas, 3 omitidas y 1 fallida. La fallida es de entorno (WebKit, `dl.spec.ts`, timeout) y su grupo pasó aislado (31/31).
  - Data Governance: `e2e/dg*` 218/218 y `tests/dg-*` 1066 más 1 `todo`.
- **Veredicto: GO CONDICIONAL**, por el objetivo de §18 no alcanzado y la animación por fases limitada a dos vistas. Detalle en [informe-final.md](informe-final.md).