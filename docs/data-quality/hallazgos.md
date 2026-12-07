# Registro de hallazgos y cierre — Fase 4: Data Quality & Integrity

Revisiones independientes, todas con Sonnet como subagente y en modo de solo lectura:
- R1: dominio y gobernanza.
- R2: ciencia de datos.
- R3: frontend, pedagogía y rendimiento.
- R4: QA adversarial.

Después de las correcciones hubo dos verificaciones focalizadas, cada una con un agente distinto del que implementó:
- V5: dominio.
- V6: candado.

Estados posibles: **Corregido**, **Corregido (verificado)** (cuando lo confirmó un verificador independiente), **Aceptado** (limitación documentada) y **Pendiente**.

## Dominio y gobernanza (R1)

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| DQ-01 | Crítico | Bloqueante en ERROR/UNKNOWN/sin evaluar no bloqueaba | Corregido (verificado V5): «no concluyente» |
| DQ-02 | Alto | `fitness` omitía reglas ausentes | Corregido (verificado V5) |
| DQ-03 | Alto | Índice parcial podía ser «apto» | Corregido (verificado V5): «apto con reservas» |
| DQ-04 | Medio | Veredicto del índice confundible con el de propósito | Corregido: «Veredicto del índice (sin propósito)» |
| DQ-05 | Medio | Cobertura contaba NOT_APPLICABLE | Corregido (verificado V5) |
| DQ-06 | Medio | Obligatorio nulo sin regla de completitud invisible | Corregido (verificado V5): UNKNOWN |
| DQ-07 | Medio | `validateRule` sin compatibilidad de tipos | Corregido |
| DQ-08 | Medio | Metadatos, ids repetidos, versión de regla | Corregido (verificado V5) |
| DQ-09 | Alto | Remediación sin control de actor, motivo ni objetivo | Corregido (verificado V5) |
| DQ-10 | Medio | Excluir marcaba REMEDIATED | Corregido (verificado V5): CLOSED |
| DQ-11 | Medio | Corrección con evidencia en consistencia; procedencia sobreafirmada | Corregido (verificado V5) |
| DQ-12 | Medio | Actores del ciclo de vida | Corregido (verificado V5): define el steward, cierra el propietario, verifica auditoría |
| DQ-13 | Medio | Peso 0 silencioso | Corregido (verificado V5) |
| DQ-14 | Bajo | SET NULL sobre FK obligatoria | Corregido: nota y pregunta |
| DQ-15 | Bajo | «Reintento» afirmado sin evidencia | Corregido: «duplicado probable» |
| DQ-16 | Bajo | Ventas sin VAL-01 | Corregido |
| DQ-17 | Bajo | Inconsistencias documentales | Corregido |
| DQ-18 | Bajo | Etiquetas de roles y taxonomía | Corregido |
| DQ-19 | Bajo | Cap. 3 prometía la cadena vacía | Corregido: texto reformulado |

## Ciencia de datos (R2)

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| DS-01 | Alto | Falsos positivos inalcanzables en el laboratorio | Corregido (verificado V5): recompras legítimas |
| DS-02 | Medio | «El tratamiento no mejora» dependía de la semilla 42 | Corregido: redactado «con esta semilla» (mejora en 49/60) |
| DS-03 | Bajo | Umbral de ruido | Corregido: < 0,5 puntos = ruido |
| DS-04..08, DS-11 | Medio/bajo | Unidad registro y ERROR, histograma, tipo no finito, benchmark, redondeo | Corregido (`1325e85`) |
| DS-09, DS-10 | Bajo | Simplificaciones estadísticas | Aceptado (`limitaciones.md`, `ml.md`) |

## Frontend, pedagogía y rendimiento (R3)

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| FE-01..06 | Alto | Fugas del candado: historial, banda, código, temporizador, `sr-only` | Corregido (verificado V6) |
| FE-07 | Medio | Evidencia visible bajo candado (catálogo, 81/0, cap. 9) | Corregido el encabezado del cap. 9; el resto, Aceptado como evidencia según la política de evidencia (gate F5) |
| FE-08 | — | Persistencia del candado | Sin incidencias |
| FE-09 | Medio | El objetivo del cap. 1 prometía propósitos | Corregido: objetivo reformulado |
| FE-10 | Medio | Cap. 16 mostraba la matriz en el paso 0 | Corregido |
| FE-11 | Medio | Banda recortada | Corregido |
| FE-12 | Medio | Tipografía densa en Presentación | Corregido en el gate F5 (`557ce35`): menos información simultánea sin reducir el texto; medido a 1280×720 y 1920×1080. No se probó con proyector físico |
| FE-13 | Medio | Tablas con scroll horizontal | Corregido (sin revisión visual a 1280/1920) |
| FE-14 | Medio | ML a 20.000 bloqueaba unos 2 s | Corregido: máximo 10.000 e indicador «Calculando…» |
| FE-15 | Bajo | `prefers-reduced-motion` del sistema | Corregido en el gate F5 (`f8a4a70`): auto / sin / con animación en el núcleo, 3 simuladores |
| FE-16 | Bajo | Tabulación larga en la matriz | Aceptado: las cabeceras son botones interactivos |
| FE-17 | Bajo | Tabla de confusión demasiado ancha | Corregido |

## QA adversarial (R4)

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| QA-01 | Medio | `store.set({table:'constructor'})` dejaba la pantalla en blanco | Corregido (`Object.hasOwn`) |
| QA-02 | Medio | Pesos en 0 → mensaje de «falta evidencia» | Corregido (verificado V5) |
| QA-03 | Bajo | Decimales en campos de porcentaje | Corregido: enteros |
| QA-04 | Bajo | Reglas hostiles lanzaban excepción | Corregido (V5 parcial → completado en `1235b8d`) |
| QA-05 | Bajo | Configuración `null` | Corregido (verificado V5) |
| QA-06..08 | Medio | Remediación con estrategia, actor, objetivo y valores hostiles | Corregido (verificado V5) |
| QA-09 | Medio | ML bloqueaba la interfaz | Corregido (igual que FE-14) |
| QA-10 | Bajo | El candado se elude con `sessionStorage` | Aceptado: control pedagógico, documentado |
| QA-11 | Bajo | Rótulos de paso con datos bajo candado | Corregido (V6 parcial en cap. 12 pos. 7 → completado; E2E con la cadena prohibida) |
| QA-12 | Bajo | `setSteps(NaN)` en el núcleo | Aceptado: núcleo compartido, solo alcanzable por API de desarrollo |
| QA-13 | Bajo | Ids de registro nulos o repetidos | Corregido (verificado V5) |
| QA-14 | Bajo | Acotado sin aviso en el índice | Corregido: nota `aria-live` |

## Verificaciones posteriores

- **V5 (dominio):**
  - 19 corregidos y QA-04 parcial.
  - Dos defectos nuevos: imputar `null` daba REMEDIATED y `when` desconocido no se validaba. Ambos corregidos en `1235b8d`, con prueba de regresión.
- **V6 (candado):**
  - FE-01..06 corregidos y QA-11 parcial.
  - Tres dudosos que decidirá el docente; se mantienen visibles como evidencia o datos:
    - la tabla del síntoma del cap. 12;
    - el rótulo «Variante experimental» del cap. 14;
    - la columna de responsables del plan del cap. 13.
- Las correcciones posteriores a V5 y V6 solo se verificaron con pruebas automáticas, sin un tercer revisor.

## Cierre técnico (commit de cierre)

- **Vitest:** 422 pasan (15 archivos).
- **E2E completa de los 3 simuladores** (Chromium y WebKit, `5571576`): 954 pasan, 2 omitidas, 0 fallan.
- **E2E de Data Quality tras QA-11 y axe en 5 resoluciones:** 474 pasan, 2 omitidas, 0 fallan.
- **Seguridad:** CSP intacta, sin ganchos en `dist/`, 0 vulnerabilidades, sin `eval` ni peticiones externas.
- **Capacidad oficial:** 10.000 registros base en el generador y 10.000 filas en el ML (`benchmarks.md`).

## Veredicto de Opus: GO CONDICIONAL

El simulador cumple el alcance de la fase:
- dominio puro y determinista;
- los 16 capítulos;
- los 4 modos con un candado sin fugas detectadas;
- código sincronizado en Pandas, SQL y Pandera;
- verdad de referencia;
- pruebas y documentación.

Condiciones antes del uso en clase:
1. Revisar FE-12 (legibilidad en Presentación a 1920×1080) proyectando en el aula.
2. Que el docente confirme la frontera entre evidencia y respuesta bajo candado (FE-07 y los dudosos de V6).
3. Repetir la verificación independiente de las correcciones posteriores a V5 y V6 si se quiere la misma garantía que el resto.

WCAG 2.2 AA sigue siendo un objetivo: axe no basta para declarar conformidad, y no se probaron lectores de pantalla ni Firefox.

## Gate de la Fase 5 (cierre de condiciones)

- **Política de evidencia frente a respuesta** (decisión del director): contrato `evidence`/`reveals` por pregunta.
  Se resuelven así los tres dudosos de V6:
  - tabla del síntoma del cap. 12: visible como evidencia;
  - «Variante experimental» del cap. 14: rótulo neutro «Cuarta tubería» bajo candado;
  - responsables del cap. 13: visibles como contexto; el aprobador queda oculto.
  Documentada en `docs/simulation-development-standard.md` §16.
- **FE-12**: Presentación reducida (banda de 5 campos, un listado, sin tablas repetidas). A 1920×1080 se ven entre un
  15 % y un 51 % menos palabras según el capítulo, y la banda pasa de 183–316 px a 108–148 px. Capturas
  `docs/capturas/data-quality/presentacion-*`. Residuos:
  - cap. 13 a 1280×720: la bitácora se desplaza dentro de la vista;
  - cap. 15: la leyenda de roles ronda los 10,5 px.
- **Movimiento reducido** (FE-15): resuelto en el núcleo.
- **Omitidas**: las 2 omitidas de ambas ejecuciones son las mismas, `e2e/dq.spec.ts` «capturas del capítulo 10»
  (1280×720 y 1920×1080).
  - Se omiten en WebKit por diseño: las capturas de documentación solo se escriben desde Chromium.
  - Se ejecutan con `--project=chromium`.
  - Los estados que capturan se ejercitan en WebKit en otras pruebas, así que solo se pierde la captura.
- **Verificación**: E2E de Data Quality, movimiento, accesibilidad y ETL en Chromium y WebKit: 638 pasan, 2 omitidas
  y 0 fallan. Vitest `dq-module` + movimiento: 62/62.
- **Verificación independiente del gate (2.1/2.6)**: ver la sección siguiente.

## Verificación independiente del gate F5 (2.1/2.6)

Agente verificador de solo lectura, que no implementó los cambios. Ejecutó specs propios temporales (ya borrados) en Chromium y
WebKit a 1280×720 y 1920×1080, y Vitest `dq-treatment`, `dq-module` y `motion` (81/81). No replicó la E2E completa del repo.

| Punto | Veredicto |
|---|---|
| QA-04, QA-11 y defectos post-V5 | Parcial: verificados; residuo D-6 en la API de dominio |
| Candado del cap. 12 y variantes bajo candado | Parcial: sin fugas de clasificación en 8 posiciones × 2 variantes; D-1 y D-2 |
| Banda, historial y cambios de modo | Verificado |
| Navegación, recarga y restauración | Verificado (0 errores de consola) |
| Política de evidencia (`557ce35`) | Parcial: caps. 13 y 14 sin fugas; el cap. 12 muestra la FUENTE como evidencia (decisión docente) |
| FE-12 (Presentación) | Parcial: −16 % a −51 % de palabras confirmado; D-3, D-4 y D-5 |
| Movimiento reducido | Verificado en 3 simuladores × 2 navegadores × 2 resoluciones; axe 0 violaciones |

| Id | Severidad | Hallazgo | Estado |
|---|---|---|---|
| D-1 | Media | Bajo candado, el cap. 12 decía «Carga del 15 de noviembre registrada»: presenta como hecho lo que el dominio trata como hipótesis | Corregido: «Bitácora de cargas: sin consultar todavía» (`content/programs2.ts`) |
| D-2 | Baja | Los `value` de las opciones de variante exponían ids (`leakage`) con candado | Corregido en el núcleo (`ShellHeader.tsx`): con candado el `value` es el índice. Prueba E2E nueva en `e2e/dq.spec.ts` |
| D-3 | Media | A 1280×720 en Presentación, los caps. 11 y 15 necesitan desplazamiento interno (además del 13 ya declarado) | Aceptado como residuo: el contenido no se pierde, se desplaza dentro de la vista; no hay desbordamiento del documento. Se recomienda 1920×1080 para proyectar |
| D-4 | Media-baja | Texto de 10,66–10,92 px a 1280×720 en los caps. 11, 13 y 15 | Aceptado: cumple el mínimo del estándar (10,5 px); la legibilidad a distancia queda sin probar con proyector |
| D-5 | Baja | Quiebre de palabras en la bitácora del cap. 13 («confirmad/o», «ACC-/01») | Corregido en dos pasos: `overflow-wrap: break-word` (`b8ea782`) y, tras la verificación focalizada que encontró «ACC-/01» y «2026-/11-/12» todavía partidos, identificadores y fechas sin quiebre (`b49d6ff`) con prueba E2E |
| D-6 | Baja | `validateRule`, `indicators` y `qualityIndex` lanzaban con reglas nulas, sin `check` o con tablas heredadas (`toString`) | Corregido (`domain/rules.ts`, `domain/metrics.ts`); prueba `tests/dq-robustness.test.ts` |
| Obs. | Baja | La preferencia de movimiento persiste en Batch y no en ETL ni DQ | Diseño previo: ETL y DQ no persisten ninguna preferencia de presentación (tampoco la tipografía); Batch persiste todas. Se registra para las pruebas de plataforma |

Observación de diseño: las claves `evidence` de los caps. 12 y 13 son declarativas (esos elementos nunca se ocultan); el
contrato se aplica a través de `concealedKeys` sobre `reveals`.

### Verificación focalizada de las correcciones

Segundo agente independiente sobre `b8ea782`: D-1, D-2 (incluidos ETL y Batch con y sin candado) y D-6 (26 casos hostiles
propios) **verificados**; D-5 **parcial** (quedaban quiebres tras el guion), corregido en `b49d6ff`. Suites ejecutadas por el
verificador: Vitest `dq-`/`motion` 175/175; E2E dq+etl+phase2 Chromium+WebKit 644 pasan, 2 omitidas, 0 fallan. La corrección
final de D-5 solo está cubierta por la prueba automática nueva (getClientRects) y por la E2E dq (487 pasan, 2 omitidas,
1 inestable: axe 3840×2160 en WebKit, pasa al repetir); no tiene una segunda verificación independiente.
