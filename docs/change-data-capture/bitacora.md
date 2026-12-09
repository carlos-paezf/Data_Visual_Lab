# Bitácora · Fase 7 (Full Load, Incremental Load & CDC)

Estado recuperable de la fase. Metodología: [metodologia-agentes.md](../metodologia-agentes.md). Los modelos se
registran como **solicitados** (la herramienta Agent no confirma el modelo efectivo).

## 2026-12-08 · Baseline

- Rama `main`, HEAD `e0caf08` = `origin/main` (comprobado con `git fetch`: sin diferencias). La Fase 6 está publicada.
- Árbol de trabajo limpio; ignorados: `dist/`, `dist-bench/`, `node_modules/`, `test-results/`, `.impeccable/`.
- Cinco simuladores en `src/simulations` (batch-vs-streaming, etl-vs-elt, data-quality, integration-vs-federation,
  medallion). El catálogo reserva `cdc` como `planned`.
- La regresión E2E completa de la Fase 6 se ejecutó sobre `079e93a`; `e0caf08` añadió DOC-01, DOC-07 y documentación.
  No se atribuye esa regresión a `e0caf08`.

## Gate F7-G01…G06 (lanzado)

| Id | Tarea | Delegado (modelo solicitado) | Archivos propietarios |
|---|---|---|---|
| F7-G01 | Benchmark de interfaz de Medallion en producción | Sonnet | `scripts/bench-med-ui.mjs`, `bench-results/med-ui-*`, `docs/medallion/benchmarks.md`, optimizaciones acotadas en `medallion/components|state` |
| F7-G02 | Sincronización documental (DOC-10) | Sonnet | `tests/medallion-docs.test.ts`, `medallion/content/**`, `docs/medallion/{guia-docente,preguntas,capitulos}.md` |
| F7-G03 | VF-10 (panel docente tapa «Observado») | Sonnet | `integration-vs-federation/**`, E2E de IvF |
| F7-G04/G06 | Inventario de referencias desactualizadas | Haiku (solo lectura) | — |
| F7-G05 | Clasificación y eliminación controlada | Sonnet | `medallion/domain/governance.ts`, pruebas de gobernanza |

Hallazgos de Opus previos a la delegación:

- **F7-G04:** existen `window.__dvl_med` (`medallion/state/store.ts`) y `window.__dvl_lab` (`medallion/state/lab.ts`),
  condicionados a `import.meta.env.DEV || VITE_DVL_BENCH === '1'`. `docs/medallion/arquitectura.md`,
  `docs/medallion/limitaciones.md`, `docs/medallion/pruebas.md`, `docs/arquitectura.md` y
  `docs/limitaciones-y-evolucion.md` afirman que Medallion no registra gancho (citan `__dvl_medallion`, nombre que no
  existe). `docs/medallion/regresion.md` sí lo describe correctamente. Corrección: documental.
- **F7-G05:** `classify` trata lo desconocido como `restricted`, pero `applyBronzeRetention` depura solo
  `RESTRICTED_ATTRIBUTES` (`email`, `documento`). La ingesta admite atributos no declarados si están todos los
  obligatorios. Hipótesis: un atributo no declarado (clasificado `restricted`) sobrevive a la eliminación controlada.
  Diseño: la depuración se deriva de `classify` (fuente única); `RESTRICTED_ATTRIBUTES` pasa a ser derivado.

## Especificación CDC

- `docs/change-data-capture/especificacion.md` redactada por Opus (dominio, contratos, invariantes I1–I19,
  incidentes, métricas, laboratorio).
- Revisión de viabilidad: Sonnet (solo lectura), lanzada.
- Revisión de viabilidad (Sonnet, solo lectura): 16 observaciones (2 bloqueantes, 6 altas). Todas aceptadas; decisiones
  en el Apéndice A de la especificación (versión `[commitLsn, seqInTx]`, dos checkpoints, `change_seq`, corte por
  `endAt`, eventos inmutables + `ConsumerLog`, matriz `validateConfig`, incidentes 19 y 20, invariantes reformuladas,
  deltas con keyframes).
- Inventario F7-G04/G06 (Haiku): ~60 referencias; correcciones documentales aplazadas hasta que G01/G02 liberen
  `docs/medallion/*`.

## Incremento B (lanzado en paralelo con el gate; archivos disjuntos)

| Tarea | Delegado (modelo solicitado) | Archivos |
|---|---|---|
| B1 Motor de dominio CDC | Sonnet | `src/simulations/change-data-capture/domain/**` salvo `reference.ts`; `tests/cdc-*.test.ts` salvo `cdc-reference*`; `bench/cdc.bench.ts` |
| B2 Oráculo independiente | Sonnet (otro agente, sin acceso al código del motor) | `domain/reference.ts`, `tests/cdc-reference.test.ts` |

## Cierre del gate F7 (2026-12-08)

| Id | Resultado | Evidencia |
|---|---|---|
| F7-G01 | **Resuelto.** Capacidad de Medallion: motor (Node) 5.000 oficial / 10.000 experimental; interfaz (Chromium, build de producción) 5.000 oficial / 10.000 experimental. Causa raíz de la falta de respuesta: `setTimeout(0)` vencía antes de pintar «Ejecutando…»; `afterPaint` (rAF + guarda de 100 ms) y estado «Comparando…». Primer fotograma tras el clic (5.000, append): 272 → 1,2 ms. Bundle de Medallion 628.443 B (178.334 B gzip): solo medido; sin optimización (deuda diferida). | `scripts/bench-med-ui.mjs`, `bench-results/med-ui-{antes,produccion}.json`, `docs/medallion/benchmarks.md` |
| F7-G02 | **Resuelto (DOC-10).** `guia-docente.md`, `preguntas.md`, `escenarios.md` y `capitulos.md` se generan desde el código; prueba de sincronía, ≥2 preguntas por capítulo, cifras de rótulos de escenarios contra el motor; regeneración prohibida con `CI`. Material no derivable en `guia-general.md` (no generado, sin cifras). | `tests/medallion-docs.test.ts` |
| F7-G03 | **Resuelto (VF-10).** Reproducido en Chromium y WebKit a 1920×1080; causa: `.drawer-over .drawer` absoluto (≈340 px × escala) sobre `.metrics`; regla acotada en `ivf.css`. | `e2e/ivf-layout.spec.ts` (5 resoluciones, caps. 8 y 15, fontScale 0,85/1/1,4, 2299 px) |
| F7-G04 | **Resuelto (documental).** Ganchos reales `__dvl_med` y `__dvl_lab` solo en DEV o `VITE_DVL_BENCH=1`. Build normal verificado por Opus: sin `__dvl*` ni `__fixture`, CSP presente; build de benchmark sí los contiene. | build en scratchpad + grep |
| F7-G05 | **Defecto real corregido.** Un atributo no declarado (`classify` → `restricted`) sobrevivía a la eliminación controlada en Bronze y en copias de `run.request` (incluidas entregas rechazadas y ejecuciones fallidas); `details.attributes` era fijo. Fuente única: `isRestrictedAttribute = classify(k) === 'restricted'`; `RESTRICTED_ATTRIBUTES` derivado e informativo. Bronze sigue aceptando atributos no declarados (limitación del escenario). Valores anidados y hash sin sal: limitaciones declaradas. | `tests/medallion-classification.test.ts` |
| F7-G06 | **Resuelto.** Referencias vigentes corregidas; lo histórico se conserva con «Estado posterior» fechado. VF-08 cerrado, DOC-09 actualizado, omisiones E2E listadas. | docs/** |

Revisión independiente (Sonnet, sin participación previa): G01, G02, G03 y G05 **CERRADOS**; residuos bajos
(`try/finally` en el laboratorio, guarda de CI, cobertura de fontScale en VF-10) corregidos por Sonnet; valores
anidados y hash sin sal declarados como limitación. Ataque de G05: centinelas con claves hostiles (`__proto__`,
`constructor`, `Email`) en todas las rutas: 180 apariciones antes de la retención, 0 después.

Pruebas tras las correcciones (en solitario): `vitest run medallion ivf-docs` 15 archivos / 699 pruebas OK;
`tsc --noEmit` OK; Playwright `e2e/ivf-layout.spec.ts` 64 casos OK (Chromium y WebKit); `e2e/ivf` 405 OK + 1
omitida (antes de los casos añadidos); `e2e/medallion` en Chromium 250 OK y 5 fallos por espera de carga bajo
contienda de agentes, repetidos en solitario: 27/27 OK (inestabilidad del entorno, no defecto del producto).

## Incremento B cerrado (2026-12-08)

- B1 motor (Sonnet): `domain/` (20 archivos, ~3.900 líneas). Resultados canónicos derivados del motor: Full Load
  5/290000; incremental base 6/365000, T003 extra, +75000; CDC 5/290000; C104 = 2 eventos de una transacción; LSN de
  A13 con y sin A201; A201 sin efecto con `commit-only`; `as-read` aplica 99000 en T007. Incidentes 1–20 con efecto
  y recuperación; I1–I19 con prueba nombrada; 320 secuencias aleatorias; mutaciones (`MutationHooks`) detectadas.
  Correcciones durante las pruebas: búfer atómico que contaba una reentrega como evento distinto; estado del conector
  tras resnapshot; extracción final ausente en el laboratorio.
- Decisión de Opus: la regla `T<n> → n × 1000` para `updated_at` inicial se sustituye por `InitialRow.updatedAt`
  explícito (por defecto `initialAt`).
- B2 oráculo (Sonnet, otro agente): `reference.ts` sin acceso al motor (recorre el guion por `endAt`; sin log, LSN,
  conector ni consumidor). Diferencial (`tests/cdc-differential.test.ts`, 23 pruebas): I16, I17, 320 guiones con
  duplicados, desorden, fallos y reinicios → convergencia exacta; incremental: solo `extra` de claves borradas o casos
  A3 clasificados; atomicidad; políticas incorrectas nunca «convergidas» en silencio; `reconcileAt` coincide con
  `compareWithExpected` categoría a categoría. Sin divergencias del motor.
- Observación para el Incremento C: el `Run` no expone un registro de commits del destino; el oráculo lo deriva de
  `consumer.apply` + `target.commit`. Un descarte por obsoleto dentro de una unidad atómica cuenta como parte de la
  transacción (I10 prevalece).
- Opus (excepción registrada): añadió `'change-data-capture': 'cdc'` a la guarda ARQ-F3-06 de
  `tests/extensibility.test.ts` (una línea) para que el commit compile y pase.
- Verificación de Opus: `tsc --noEmit` OK; `vitest run cdc extensibility` 8 archivos / 208 pruebas OK; el módulo solo
  importa de sí mismo y de `src/shared`.
- Tiempos del motor en Node (medianas, n = 3, indicativos): log-CDC `labExecute` 8 / 21 / 69 / 185 / 798 ms para
  100 / 500 / 2.000 / 5.000 / 10.000 operaciones de origen (≈81.000 operaciones en el Run a 10.000); `stateAt` ≤ 3 ms.

## Incremento C · experiencia vertical (2026-12-08)

- Sonnet: módulo `change-data-capture` disponible en el catálogo (sustituye `planned('cdc')`); armazón compartido;
  capítulos 1 y 2 completos, 3–16 «en preparación»; diagrama principal con animación derivada de la operación;
  comparador de estrategias, matriz de reconciliación y vista de transacciones; código sincronizado; candado con
  `concealedKeys` y prueba de fugas textuales; documentos generados (`tests/cdc-docs.test.ts`); gancho
  `window.__dvl_cdc` solo en DEV / `VITE_DVL_BENCH=1`. Glosario central: +13 términos y módulo añadido a 11 existentes.
- Validación de Opus sobre capturas: 3 defectos (desborde de «Antes → después» a 1280×720, conclusión recortada a
  1920×1080, ficha animada sobre el rótulo del Extractor) + densidad en Presentación. Corregidos con aserciones E2E
  geométricas. Nota: las capturas se generan con factor de escala 2.
- Andamiaje del Incremento D: registros por línea (`views/lN`, `styles/lN.css`, `domain/code/lN.ts`, guía dentro de
  cada `chNN.ts`); pruebas de módulo y E2E recorren automáticamente los capítulos disponibles.
- Pruebas (Sonnet, en solitario): `tsc` OK; Vitest 1594 OK; Playwright `cdc` + `library` 96 OK en Chromium y WebKit.

## Incrementos D y E · capítulos 3–16 e integración (2026-12-08)

- D en cinco líneas Sonnet paralelas con archivos disjuntos (andamiaje del Incremento C): L1 caps. 3, 4, 5, 9;
  L2 caps. 6, 7, 8; L3 caps. 10, 11, 12; L4 caps. 13, 14; L5 caps. 15, 16 (laboratorio con solicitado → aceptado →
  efectivo, hipótesis, semilla, 5.000 oficial provisional y 10.000 experimental rotulado). Las líneas reportaron
  necesidades de archivos compartidos sin editarlos.
- Hallazgos de integración decididos por Opus: (1) **defecto** `variantKey` sin `primary` → caché compartida entre
  variantes; (2) `listingOf` elegía el primer listado; (3) resaltado SQL por `kind`; (4) **fugas bajo candado fuera de
  las vistas** (narrativa, explicación, historial, métricas, diagrama, línea de progreso) señaladas por L2, L3 y L4.
- E (un único integrador Sonnet): clave de caché completa con regresión; listado preferido por capítulo/variante;
  `lang` por listado; enmascarado general (`content/mask.ts`, 13 reglas activadas por `concealedKeys`; conserva ids,
  posiciones y offsets como evidencia) y `tests/cdc-leaks.test.ts` (un `it` por capítulo, ≤ 1 s cada uno; por
  mutación, sin reglas fallan 11 capítulos); 43 términos de glosario; capturas solo desde Chromium (`saveDocShot`);
  ruta de cinco sesiones en el panel docente (`content/teacherGuide.ts`), marcada como cobertura **inferida** (no hay `guia-general.md` en CDC); documentos regenerados.
- Verificación: integrador — `tsc` OK, Vitest 1741 OK, Playwright `e2e/cdc*` 1142 OK (571 Chromium + 571 WebKit).
  Opus en solitario — `tsc` OK; Vitest 57 archivos / 1741 OK.
- Nota de integración: `c418dd2` contiene el glosario que debió ir en `3477efe`; `3477efe` aislado no pasa la prueba
  de glosario. No se reescribe el historial.

## Revisiones R1–R4 y correcciones (2026-12-08 / 2026-12-09)

- Revisores (modelos solicitados): R1 Data Engineering (Sonnet), R2 Sistemas distribuidos (Sonnet), R3 Frontend,
  pedagogía y rendimiento (Sonnet), R4 QA adversarial (Opus). Ninguno revisó su propio código. Detalle en
  `hallazgos.md`.
- Resultado: 4 altos (R4-01 snapshot reiniciado pierde un borrado; R2-01/R4-02 ciclo de re-snapshot sin fin;
  R3-01 marca sobre el importe; R3-03 maquetación a 1280×720), medias y bajas.
- Causa raíz y decisiones (Opus): `restartLsn` deja de ser `confirmed+1` (A2 reescrito: menor BEGIN de las
  transacciones abiertas o confirmadas sin confirmar al consumidor; las abortadas dejan de anclar al leer su
  ROLLBACK; guarda de progreso); el reinicio de snapshot reemplaza el corte; I18 con término `superseded`.
- Correcciones en tres lotes Sonnet con archivos disjuntos (motor; contenido, listados y glosario; interfaz), cada
  corrección con regresión que falla sin ella (`tests/cdc-review-fixes.test.ts`, 41; `tests/cdc-r3-ui.test.ts`;
  `e2e/cdc-r3-layout.spec.ts`, 19).
- Verificación independiente por los revisores originales (no implementadores): R4 — altos cerrados, fuzz de 7000
  corridas sin divergencias ocultas, hallazgo nuevo de fidelidad (anclaje de transacciones abiertas) corregido;
  R3 — 6 de 10 cerrados en primera pasada, segunda ronda para R3-03 y nuevos R3-11..R3-14 (visor de código
  compartido a ≥ 12 px; narrativa en hueco propio fuera del área desplazable). R3-08 con A− 0,85 aceptado como
  limitación.
- Excepción de Opus: umbral de tiempo de la prueba R4-05 de 50 a 500 ms (fallaba solo con la suite en paralelo).
- Verificación (Opus): `tsc` OK; Vitest 59 archivos / 1786 OK. Implementador de interfaz: Playwright `e2e/cdc`
  Chromium 590 OK; `cdc-r3-layout` WebKit 19 OK; resto de specs Chromium 1058 OK (visor compartido).

## Cierre de la Fase 7 (2026-12-09)

- Benchmark de interfaz CDC (Sonnet; `scripts/bench-cdc-ui.mjs`, build de producción, Chromium): capacidad oficial
  5.000 (motor e interfaz), experimental 10.000. El bloqueo a 5.000 no se reproduce en producción; el 85–90 % es
  motor (oráculo superlineal). R4-08 aclarado: 17–21 s era un perfil extremo en Node.
- Documentación completa (Sonnet, 23 documentos nuevos y documentos generales). Ocho incoherencias detectadas al
  redactar: dos defectos de catálogo (recuperación del incidente 19 con `append`, que nunca converge; impacto
  inexacto del incidente 6) corregidos por Sonnet con prueba para los 20 incidentes; el resto, redacción de la
  especificación, hallazgos y bitácora corregida por Opus.
- Textos de capacidad «provisional» sustituidos por la decisión medida.
- Excepción de Opus: aserción E2E de `cdc-l5` actualizada al texto nuevo de capacidad.
- Regresión final (Opus): `tsc` OK; Vitest 59 / 1787 OK; build, CSP, sin ganchos ni peticiones externas; `npm audit`
  0 / 0; Playwright 6 simuladores Chromium + WebKit 3288 OK, 3 omitidas, 5 fallidos en la ejecución original durante ediciones concurrentes, aprobados al repetirlos aislados; E2E CDC final 1180 OK. Veredicto: **GO** (ver `informe-final.md`).
