# Hallazgos de las revisiones independientes — Change Data Capture

Revisiones sobre HEAD `c418dd2`. Revisores: R1 Data Engineering (Sonnet), R2 Sistemas distribuidos (Sonnet), R3 Frontend/pedagogía/rendimiento (Sonnet), R4 QA adversarial (Opus). Modelos registrados según lo solicitado.

Decisión: **C** = corregir antes del cierre; **D** = diferido y documentado en limitaciones; **N** = sin acción.

## R1 — Data Engineering

Veredicto del revisor: aprobado con observaciones (0 críticos, 0 altos, 9 medias).

| Id | Sev. | Tema | Causa raíz (Opus) | Decisión |
|---|---|---|---|---|
| R1-01 | media | `rowsRead` no cuenta las filas del snapshot en CDC; el texto dice «el log lee 0 de la tabla» | La métrica solo suma lecturas de consultas por cursor; el snapshot emite `snapshot.row` sin contabilizar | C: contar filas del snapshot en `rowsRead` y matizar ch01/ch05 |
| R1-02 | media | Falta variante «solo log, sin snapshot» en el cap. 7 | Contraejemplo de «CDC elimina snapshots» solo alcanzable en el laboratorio | C: añadir variante `none` al cap. 7 |
| R1-03 | media | Listado de snapshot difuso con una sola sentencia | Ejemplo pedagógico mal elegido: una sentencia ve un único estado | C: ejemplo en lotes |
| R1-04 | media | `updated_at = now()` contradice la marca por sentencia | `now()` es inicio de transacción en PostgreSQL | C: `clock_timestamp()` |
| R1-05 | media | Trigger con secuencia también pierde la transacción larga y no se advierte | Contenido de ch04/ch05 y glosario omiten lo que el motor ya modela (A3) | C: texto en ch04, ch05 y glosario |
| R1-06 | media | `TRUNCATE` presentado como no atómico en sí | Falta declarar autocommit | C: matizar listado y glosario |
| R1-07 | media | `sql.full.swap` falla al renombrar sobre tabla existente | Listado divergente del de L1 | C: alinear con `l1c.full.swap` |
| R1-08 | media | Retención como ventana fija frente a slots de PostgreSQL | Simplificación no declarada | C: limitación explícita en cap. 14 |
| R1-09 | media | Definición de CDC en el glosario excluye polling y triggers | Definición demasiado estrecha | C: redefinir |
| R1-10 | baja | Matices de glosario (deduplicación, Full Load, registro, cursor compuesto) | Redacción | C |
| R1-11 | baja | Identidad de réplica por defecto y `peek_changes` con `pgoutput` | Listados | C |
| R1-12 | baja | Timeout de 5 s en `cdc-module.test.ts` bajo carga | Prueba pesada sin timeout explícito | C: timeout 30 s |
| R1-13 | baja | `inconsistent` marcado en la carga inicial con `append` | Condición demasiado amplia | C |
| R1-14 | baja | `rowVersion` nulo coincide en el motor, distinto en SQL | Regla de tolerancia no documentada | C: anotar en listado |
| R1-15 | baja | Afirmaciones absolutas en ch01 y ch15 | Redacción | C |
| R1-16 | info | Sintaxis PostgreSQL válida | — | N (anotar PG 11+) |
| R1-17 | info | Precisión del contenido correcta | — | N |
| R1-18 | info | Cursor por marca de commit no mencionado | Simplificación razonable | D |

## R2 — Sistemas distribuidos

Veredicto del revisor: aprobado condicionado (1 alta bloqueante). Convergencia, reordenamiento, `restartLsn` con transacciones largas, re-captura y límite de retención verificados con fuzz (~35 000 ejecuciones).

| Id | Sev. | Tema | Causa raíz (Opus) | Decisión |
|---|---|---|---|---|
| R2-01 | alta | Bucle `recovery-required → resnapshot` sin fin (OOM) | `restartLsn = confirmed+1` (literal de A2) ancla la reanudación en registros de una transacción abortada ya expirada; el re-snapshot no avanza esa posición. Misma raíz que R4-02 | C: `restartLsn` = mínimo BEGIN de las transacciones no abortadas aún no confirmadas; si no hay, la posición siguiente al último registro leído. Además, guarda de progreso: si un resnapshot no cambia la posición requerida, el conector emite un `recovery-required` final (`detail.final`) con motivo. A2 actualizado |
| R2-02 | media | Checkpoint `same-transaction` no se emite cuando todo el lote es obsoleto | Delta de checkpoint solo en la rama `applied&gt;0` | C |
| R2-03 | media | Falso `recovery-required` cuando solo falta un ROLLBACK expirado | Misma raíz que R2-01 | C (con R2-01) |
| R2-04 | media | `restartConsumer` reencola offsets ya en `ready`: orden roto y duplicados espurios | No vacía ni deduplica la cola antes de reencolar | C |
| R2-05 | baja | `target.lastApplied` retrocede con desorden; `lag.ms` nulo con todo aplicado | Sobrescritura sin máximo por `commitLsn` | C |
| R2-06 | baja | `retainedFrom` del estado ≠ `firstAvailable` del conector | Retención por tiempo solo se materializa en instantes de registro | C: misma función para ambos y `retention.advance` también en los instantes de verificación |
| R2-07 | baja | `recovery-required` sin desconexión si `keepMs &lt; latencyMs` | Sin regla en `validateConfig` | C: normalizar con motivo |
| R2-08 | baja | `consumerCheckpoint.commitLsn=0` tras el snapshot inicial | `persisted` no se inicializa con `skip` | C |
| R2-09 | baja | I18 omite el término `superseded` | Redacción de la spec | C: A9 I18 |

## R3 — Frontend, pedagogía y rendimiento

Veredicto del revisor: con reservas (maquetación y densidad). Sincronización, axe, rendimiento y WebKit aprobados.

| Id | Sev. | Tema | Causa raíz (Opus) | Decisión |
|---|---|---|---|---|
| R3-01 | alta | Marcas «sin confirmar» tapan el importe en el nodo Origen | `Diagram.tsx` coloca la marca en x+w-2 sobre la misma fila | C: columna propia para la marca + prueba geométrica |
| R3-02 | media | Panel de métricas con altura fija recorta la narrativa | `.metrics` sin `height:auto` en CDC | C |
| R3-03 | alta | 1280×720 con lateral y métricas: vista de 270 px, narrativa fuera | Ambos paneles abiertos por defecto en alturas bajas | C: en alturas &lt; 800 px métricas compactas + prueba geométrica |
| R3-04 | media | Rótulos solapados en Checkpoint Explorer a 4K | Rejilla sin ajuste de línea | C |
| R3-05 | media | Más de 2 conceptos nuevos por capítulo | `CHAPTER_TERMS` sin jerarquía | C: marcar 2 términos núcleo por capítulo y el resto como apoyo |
| R3-06 | baja | Cifras repetidas en cap. 9 | Redundancia de presentación | D |
| R3-07 | baja | Comentario del listado de snapshot revela la respuesta de q7-4 | Listados estáticos no enmascarados | C: neutralizar el comentario |
| R3-08 | baja | Textos de 11,5 px; diagrama no escala con fontScale | Tamaños fijos | C |
| R3-09 | baja | Datos principales a 13 px | Tamaño | C |
| R3-10 | baja | «1 efectos», «1 claves» | Falta pluralización | C |
| R3-11 | media | Visor de código compartido con textos de 9,6–11,8 px | CSS de plataforma con tamaños fijos pequeños | C (regresión de los 6 simuladores) |
| R3-12 | media | A 1366×768 la narrativa tapa la tira «Checkpoint» del cap. 2 | Narrativa fijada superpuesta | C |
| R3-13 | baja | fontScale 1.4 a 1280×720: narrativa visible &lt;60 % | Narrativa sin altura máxima | C |
| R3-14 | baja | A− 0,85 a 1920×1080, cap. 13: narrativa no visible | Maquetación de ese caso | C |

Verificación independiente (R3, segunda pasada): cerrados R3-01, R3-02, R3-04, R3-05, R3-09, R3-10; R3-03 parcial (narrativa superpuesta, resumen de métricas incompleto, lateral superpuesto a 1280); R3-08 parcial solo con A− 0,85 (11,9 px): aceptado, es la reducción elegida por el usuario y se documenta en limitaciones. Axe 72 combinaciones sin violaciones; sincronización 36 muestras sin diferencias.

## R4 — QA adversarial

Veredicto del revisor: no apto todavía (2 altos en `domain/logCdc.ts`). Fuzz diferencial de 7000 corridas; oráculo, enmascarado, aislamiento y build aprobados.

| Id | Sev. | Tema | Causa raíz (Opus) | Decisión |
|---|---|---|---|---|
| R4-01 | alta | `consistent-cut` + `interruptAfterRows` + `restart` pierde el DELETE de T003 (6 filas / 365000) | El reinicio toma un corte nuevo pero conserva en el destino las filas aplicadas por el intento interrumpido; las claves ausentes del corte nuevo nunca reciben borrado y el evento C103 se descarta por ser anterior a la posición del corte | C: al reiniciar, aplicar el snapshot como reemplazo (borrar del destino las claves del intento anterior que no estén en el corte nuevo) + regresión |
| R4-02 | alta | Bucle infinito: `cut.at` dentro de la desconexión + retención corta + `resnapshot` | Recuperación por resnapshot repetida sin progreso: la posición requerida nunca vuelve a estar retenida antes del corte | C: cota de progreso (un resnapshot por posición o máximo de intentos) que termina en estado `failed` con motivo + regresión |
| R4-03 | media | Clave `__proto__` diverge entre motor y oráculo | `target.rows` es objeto plano | C: `Map` u `Object.create(null)`; rechazar claves reservadas en `validateScript` |
| R4-04 | media | `validateScript`, `runScenario`, `resolveLabParams`, `resolveOffered` lanzan con getters o Proxy | Faltan try/catch y clonado del guion validado | C |
| R4-05 | baja | Sin cota de volumen en guion y config | Contrato sin límites | C: rechazar más de 10000 filas u operaciones y listas de más de 1000 entradas |
| R4-06 | baja | `retentionKeepLast` se normaliza sin registrar ajuste | Rama sin `adj()` | C |
| R4-07 | baja | `agree` del laboratorio compara solo conteos | Comparación agregada | C: comparar por clave |
| R4-08 | info | Laboratorio de 10000 operaciones bloquea 17–21 s | Cálculo síncrono | D: capacidad experimental documentada |
| R4-09 | info | `title` de la pestaña del cap. 7 y comentario SQL del cap. 15 | Texto fijo | C: neutralizar ambos |

Verificación independiente (R4, Opus, segunda pasada, sondas propias y fuzz diferencial de 7000 corridas): cerrados R4-01, R4-02, R2-01, R2-03, R4-03, R4-06, R4-07; R4-04 cerrado con reserva (valores numéricos mayores que el entero seguro se aceptan; impacto nulo en la interfaz). Cero divergencias ocultas, I5/I6/I18 cumplidas en cada k. R4-05 quedó abierto y se cerró después con una cota de 2.000.000 de operaciones estimadas (rechazo en &lt;50 ms). Hallazgo nuevo de fidelidad (baja): la decisión de reconexión dependía del desenlace futuro de una transacción abierta; corregido: toda transacción abierta ancla `restartLsn` hasta leer su desenlace (A2). Consecuencia: el caso R4-02 (corte dentro de la desconexión que deja C104 abierta con BEGIN expirado) termina acotado en `recovery-required` final tras ≤3 recuperaciones, que es el resultado realista.
Info: el descarte por obsoleto de una unidad atómica se registra en la operación k+1, después del checkpoint; sin pérdida.

## Gate F8 (Fase 8, 2026-12-09) — cierre focalizado de faltantes de CDC

| Punto | Hallazgo | Sev. | Causa raíz (Opus) | Corrección y evidencia | Estado |
|---|---|---|---|---|---|
| G01 | Regresión estable sobre `1a72bd7`: 3283 pass, 3 skip, 10 fail WebKit | — | 3 tiempos agotados por CPU cargada (entorno); 7 de `legibility.spec.ts` por espera fija de 450 ms antes de medir (prueba) | Repetición aislada en serie: 10/10 pass. `legibility.spec.ts` espera además geometría estable; 200/200 Chromium+WebKit. Ver `regresion.md` | Cerrado (repetido, no limpio) |
| G02 | 13 discrepancias documentales (incidentes 19/20 en D.12, `failed`, `restartLsn`, `naive-name`, `not-evaluable`, cifras de bloqueo, «pendientes», «sin push») | baja–media | Documentos no actualizados tras las correcciones R1–R4 | Corregidos; observaciones de `limitaciones.md` etiquetadas (abierta/corregida/verificada/aceptada/histórica) | Cerrado |
| G08-01 | Incidente 20: `target.inconsistent` al revés (false tras el fallo, true tras recargar) | media | Indicador fijado después de emitir `snapshot.fail`; viajaba en el parche de la operación siguiente | Se publica en `snapshot.fail` y se limpia en `snapshot.end`; regresión en `tests/cdc-incidents-docs.test.ts` | Cerrado |
| G03 (R4-04 reserva) | Números > entero seguro, NaN, ±Infinity, fracciones aceptados | media | Validación con `Number.isInteger` sin cotas por dominio | Cotas nombradas (`domain/util.ts`), rechazo en guion, normalización registrada en configuración, sumas comprobadas (`src/shared/numeric`), no evaluable/`null` con motivo; contraste BigInt en `tests/cdc-numeric.test.ts` | Cerrado |
| G04 (R4-08) | Perfil extremo alcanzable desde la UI (casilla experimental): bloqueo de decenas de segundos | alta | (1) estimador sin duplicados; (2) `heldTotal()` cuadrático con desorden; (3) `buildKeyframes` copia el estado cada 256 ops (ops × filas) | (1) estimador con duplicados + `estimateLabCost`; (2) contador incremental; (3) keyframes adaptativos con presupuesto (10000×10000: ~4,5 s → ~0,7 s) y `stateAt` por búsqueda binaria; aviso 2 s y límite 5 s con reducción visible de filas iniciales; `tests/cdc-extreme.test.ts`, `tests/cdc-keyframes.test.ts` (diferencial contra la versión anterior) | Cerrado; sin Web Workers |
| G05 (R3-03) | Verificación independiente: sin superposiciones, pero vista principal de 75–290 px con lateral y métricas abiertos (A+) | alta | Topes de altura independientes sin presupuesto global; tope de métricas crece con la escala | Presupuesto de altura en `styles/cdc.css` (`--cdc-view-min: clamp(220px, 34vh, 440px)`; narrativa y métricas ceden con desplazamiento propio); 48 pruebas geométricas nuevas por navegador en `e2e/cdc-r3-layout.spec.ts`; 7 specs CDC 1276/1276 | Cerrado (verificación independiente posterior, 144 combinaciones: vista ≥ 245/261/367 px, 0 superposiciones, narrativa 5–10 líneas). Limitación aceptada: con A+ a 1280×720/1366×768 y en 1920×1080 Exploración A+ las métricas requieren desplazamiento interno para ver un bloque completo (26/72 combinaciones; ya ocurría en 1920×1080 escala 1 caps 9 y 13) |
| G06 | Oráculo superlineal (copias completas por transacción) | media | `new Map(...)` + clon por transacción | Registro temporal por clave y aplicación atómica; 10000 ops: 918 → 10,5 ms; fuzz diferencial de 3400 guiones (`tests/cdc-oracle-perf.test.ts`); independencia conservada | Cerrado |
| G07 | README y documentos generales con estado desactualizado | baja | — | Estado vigente separado del histórico | Cerrado |
| G08 | `incidentes.md` sin sincronía con el código | media | — | Tabla generada ejecutando el motor (`UPDATE_CDC_DOCS=1 npx vitest run cdc-incidents-docs`) | Cerrado |

Vitest completo durante el gate (CPU cargada por agentes, `--testTimeout=120000`): 2261/2267; los 6 fallos se
clasifican así: 4 de tiempo bajo carga (`cdc-keyframes`, `cdc-module`, `engine` rendimiento, `wll-b3b-lab`
estimador) y `cdc-l3` aprobadas al repetirlas aisladas (104/104 y 35/35 salvo la siguiente); `extensibility`
ARQ-F3-06 falla porque la carpeta del 7.º simulador aún no tiene hoja de estilos con clase raíz (se resuelve en su
Incremento C; no afecta a CDC).
