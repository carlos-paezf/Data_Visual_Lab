# Especificación de simulador: «Calidad e integridad de datos»

| Campo | Valor |
|---|---|
| Identificador | `data-quality` |
| Término | Data Quality & Integrity |
| Carpeta | `src/simulations/data-quality/` · clase raíz de estilos `.dq` |
| Fase | 4 (commit de partida `badd618`) |
| Responsables | Dirección técnica y dominio: Claude Opus. Implementación convencional, interfaz y pruebas: Claude Sonnet (subagentes). Revisión: subagentes independientes |
| Estado | Disponible (`available` en el catálogo); veredicto de cierre en [data-quality/hallazgos.md](../data-quality/hallazgos.md) |

Sigue [simulation-development-standard.md](../simulation-development-standard.md) y
[nucleo-compartido.md](../nucleo-compartido.md). Las decisiones con impacto arquitectónico llevan el prefijo ARQ4.

## 1. Objetivo pedagógico

Objetivos generales:

1. **Evaluar** si un conjunto de datos es adecuado para un propósito concreto, distinguiendo cumplimiento de reglas,
   cobertura de la evaluación y confiabilidad de la referencia.
2. **Calcular e interpretar** indicadores de calidad con numerador, denominador, alcance y cobertura explícitos, y
   **explicar** por qué un índice ponderado favorable puede ocultar un problema crítico.
3. **Decidir** un tratamiento (corregir, imputar, deduplicar, excluir, poner en cuarentena, pedir a la fuente o aceptar
   una excepción) con trazabilidad y conociendo sus efectos sobre otras dimensiones, el análisis y un modelo predictivo.

Decisión profesional que apoya: declarar un dataset «apto para» reportes financieros, seguimiento comercial,
segmentación, predicción de abandono o detección de anomalías, y quién responde por esa declaración (gobernanza).

Objetivo observable por capítulo: ver §3.

## 2. Prerrequisitos conceptuales

Supone conocidos: tablas, claves primarias y foráneas, JOIN, agregación, nociones de estadística descriptiva y de
clasificación supervisada. Recomendable haber visto ETL vs. ELT (cuarentena y linaje), sin imponer orden.

Introduce (se registran en el glosario con su término inglés): calidad de datos (Data Quality), adecuación al propósito
(Fitness for Purpose), perfilamiento (Data Profiling), dimensión de calidad, completitud, validez, exactitud, unicidad,
consistencia, oportunidad (Timeliness), integridad de entidad, de dominio, referencial y de negocio, regla de calidad,
cobertura de validación, incidencia, registro afectado, duplicado excedente, superviviente (Survivorship), referencia
autorizada, índice de calidad ponderado, regla bloqueante, remediación, imputación, cuarentena, excepción autorizada,
causa raíz (Root Cause), verdad de referencia (Ground Truth), fuga de información (Data Leakage), Data Owner, Data
Steward, Data Custodian.

## 3. Guion narrativo

Dieciséis capítulos; cada uno introduce como máximo dos conceptos y tiene un objetivo observable.

| N.º | Capítulo | Programa | Objetivo observable |
|---|---|---|---|
| 1 | Fundamentos | Reglas | Leer el resultado de cada regla sobre cada registro, distinguir incidencias de registros afectados e identificar qué reglas son bloqueantes (la adecuación por propósito se completa en el cap. 11) |
| 2 | Data Profiling | Perfil | Distinguir un hallazgo estadístico (nulos, atípicos IQR, patrones) de un incumplimiento de regla |
| 3 | Completitud | Reglas | Diferenciar nulo obligatorio, nulo opcional (NOT_APPLICABLE) y cadena vacía |
| 4 | Validez | Reglas | Mostrar un valor válido e inexacto (R06) y uno inválido (R03) |
| 5 | Exactitud | Reglas | Calcular exactitud y cobertura por separado (80 % sobre el 50 %) |
| 6 | Unicidad | Reglas | Distinguir duplicados excedentes (1) de registros en grupos duplicados (2) y justificar la precedencia |
| 7 | Consistencia | Reglas | Explicar por qué R05 no es evaluable y por qué la fuente maestra también puede estar equivocada |
| 8 | Oportunidad | Reglas | Predecir el efecto de cambiar el umbral o el instante de evaluación |
| 9 | Integridad | Integridad | Distinguir una restricción que impide la escritura de un control que la detecta después |
| 10 | Motor de reglas | Reglas (por celda) | Seguir celda a celda la inspección, la incidencia y la métrica; distinguir FAIL de ERROR |
| 11 | Índices de calidad | Reglas + índice | Demostrar que un índice alto puede convivir con una regla bloqueante incumplida |
| 12 | Causa raíz | Propagación | Separar síntoma, causa inmediata, causa raíz e hipótesis con evidencia |
| 13 | Remediación | Remediación | Mostrar que resolver una dimensión puede empeorar otra y que imputar no prueba exactitud |
| 14 | Calidad para ML | ML | Comparar métricas de referencia, contaminadas y tratadas sin suponer que el tratamiento siempre mejora |
| 15 | Gobernanza | Gobernanza | Asignar cada etapa del ciclo de una incidencia a su rol y separar ejecución técnica de responsabilidad |
| 16 | Laboratorio | Generador | Medir la capacidad de detección (precision, recall) frente a una verdad de referencia independiente |

## 4. Escenarios

**Base (determinístico).** Comercio electrónico ficticio; 10 ventas (`ventas`), CRM (`clientes`, catálogo maestro) y
facturación (`facturacion`, referencia autorizada del importe, cubre 5 pedidos). Instante de evaluación fijo:
2026-11-30; umbral de antigüedad: 7 días. Detalle en [data-quality/escenarios.md](../data-quality/escenarios.md).

| Registro | Anomalía | Incidencias |
|---|---|---|
| R01, R02, R10 | Ninguna | 0 |
| R03 | Correo obligatorio ausente e importe negativo | 2 (CMP-01, VAL-01) |
| R04 | Duplicado de R02 por cliente, fecha, importe y canal, con otro pedido (reintento) | 1 (UNQ-01) |
| R05 | Cliente C99 inexistente | 1 (INT-01) |
| R06 | Importe 150.000; facturado 105.000 | 1 (ACC-01) |
| R07 | Actualizado hace 18 días | 1 (TIM-01) |
| R08 | Ciudad Cali; el CRM dice Bogotá | 1 (CON-01) |
| R09 | Teléfono opcional nulo | 0 |

Resultado: 7 incidencias, 6 registros afectados (60 %), 4 sin incumplimientos detectados. Indicadores en §14.

**Neutralidad.** Ningún escenario se ajusta para que un tratamiento gane: las cifras se derivan del motor. Cada
capítulo con alternativas tiene al menos una variante en que la alternativa «intuitiva» empeora algo (excluir reduce
cobertura; imputar mejora completitud sin exactitud; el tratamiento de ML puede no mejorar).

**Generador (capítulo 16 y ML).** Semilla configurable; registra valor solicitado, aceptado y efectivo de cada
parámetro, y un manifiesto de anomalías independiente del detector.

## 5. Modelo de dominio

Separación en `domain/` (puro, sin React): `table.ts` (contrato tabular), `types.ts`, `dataset.ts`, `rules.ts`,
`evaluate.ts` (motor), `metrics.ts`, `qindex.ts` (índice ponderado), `profiling.ts`, `integrity.ts`,
`propagation.ts`, `remediation.ts`, `governance.ts`, `generator.ts` (con manifiesto), `detection.ts` (detector frente a
verdad de referencia), `ml.ts`, `rng.ts`.

- **Resultado técnico** por celda (registro × regla): `NOT_EVALUATED`, `PASS`, `FAIL`, `NOT_APPLICABLE` (la condición
  de aplicabilidad es falsa o el valor ausente corresponde a otra regla), `UNKNOWN` (falta la referencia o el dato para
  decidir), `ERROR` (la regla no se pudo ejecutar: configuración o referencia no disponible).
- **Estado de tratamiento** por incidencia: `OPEN`, `UNDER_REVIEW`, `QUARANTINED`, `REMEDIATED`, `ACCEPTED_EXCEPTION`,
  `CLOSED`. Una incidencia = un par registro–regla con `FAIL`. Aceptar una excepción no cambia el `FAIL` original.
- Estados terminales de un registro tras la remediación: publicado, corregido (con procedencia del valor), excluido,
  en cuarentena, con excepción. Ningún registro desaparece del dataset original: la remediación produce una versión
  nueva y conserva la original.
- Simplificaciones declaradas: un solo dataset en memoria; reglas sobre la tabla principal (las referencias se
  consultan, no se evalúan); sin concurrencia ni transacciones reales en el capítulo de integridad; el modelo de ML
  es una regresión logística didáctica.

## 6. Contratos de datos

Tipos exportados en `domain/types.ts` y `domain/table.ts`. Las reglas son **declarativas** (`Check`: `notNull`, `type`,
`pattern`, `range`, `inSet`, `unique`, `exists`, `matchesReference`, `consistentWith`, `maxAge`, `compare`) con
condición de aplicabilidad opcional. Los patrones son una lista cerrada (`PATTERNS`); el laboratorio elige un
identificador, nunca escribe una expresión ni código. `validateRule` rechaza configuraciones inválidas con mensajes
concretos; el motor marca como `ERROR` las celdas de una regla inválida en lugar de lanzar.

Parámetros del laboratorio, pesos, umbrales y opciones se sanean y acotan antes de llegar al motor; el estado guarda
solicitado, aceptado y efectivo cuando difieren.

## 7. Modelo de ejecución

Pasos discretos sobre un resultado precalculado. Cada capítulo declara un **programa** que produce una lista de pasos;
la reproducción (`createStepPlayback`, `setSteps` al cambiar de capítulo) recorre esa lista y la vista se calcula como
función pura de la posición.

- Programa «Reglas»: posición = puntos de parada aplicados. Granularidad por regla (una columna de la matriz por paso;
  unidad «regla») o por celda (capítulo 10; unidad «celda»). El estado a una posición es: celdas con `at < n` evaluadas,
  el resto `NOT_EVALUATED`; métricas y resumen se recalculan con `n` (`indicators(ev, n)`, `summary(ev, n)`).
- Programas de capítulo (perfil, integridad, propagación, remediación, ML, gobernanza, generador): posición = etapa.
- Sin tiempo simulado; nada depende de la velocidad, del renderizado ni del reloj real. Retroceder, avanzar y saltar
  dan el mismo estado que reproducir desde el inicio (prueba de equivalencia).
- `PlaybackController` no cambia (ARQ4-01).

## 8. Invariantes

| Invariante | Prueba |
|---|---|
| Conservación: cada celda tiene exactamente un estado; los seis estados suman registros × reglas | `dq-domain` |
| Cumplimiento = PASS / (PASS + FAIL); UNKNOWN, NOT_APPLICABLE, ERROR y sin evaluar fuera del denominador | `dq-domain` |
| Incidencias = celdas FAIL; afectados = registros con ≥ 1 FAIL; afectados + sin incumplimientos = registros | `dq-domain` |
| Determinismo e independencia del orden de las filas (precedencia de duplicados estable) | `dq-domain` |
| Estado parcial a `n` = evaluar solo lo ya recorrido | `dq-domain` |
| Inmutabilidad de los datos de entrada y del dataset original tras remediar | `dq-domain`, `dq-treatment` |
| Excepción aceptada conserva el FAIL técnico | `dq-treatment` |
| Sin `NaN`/`Infinity`; denominador cero → «no calculable» | todas |
| Verdad de referencia independiente del detector | `dq-generator` |
| Sin fuga entre entrenamiento y prueba; preprocesamiento ajustado solo con entrenamiento | `dq-ml` |

## 9. Diseño visual

Escenario: banda de operación (la regla inspeccionando la celda) sobre el área de vistas con pestañas: Matriz, Tabla,
Perfil, Reglas, Indicadores, Índice, Integridad, Causa raíz, Remediación, ML, Gobernanza, Laboratorio. Cada capítulo
abre la suya. En maquetación compacta la banda se resume en una línea. Paneles laterales (código, explicación,
historial, inspector), métricas y docente, bajo demanda.

**Volumen lógico frente a renderizado (ARQ4-03).** La matriz evalúa todos los registros pero dibuja como máximo 50
filas por página; por encima muestra recuentos por regla y estado. La alternativa accesible es una tabla con los mismos
datos y una lista textual de incidencias.

## 10. Semántica de colores

| Estado | Glifo | Color |
|---|---|---|
| PASS | ✓ | verde (`--done`) |
| FAIL | ✕ | rosa (`--error`) |
| UNKNOWN | ? | ámbar (`--batch`, alias local `--dq-unknown`), con patrón rayado |
| NOT_APPLICABLE | – | gris (`--pending`) |
| ERROR | ! | violeta (`--transform`, alias local `--dq-error`), distinto de FAIL |
| NOT_EVALUATED | · | borde punteado, sin relleno |

El estado nunca se comunica solo con color: glifo, texto accesible y patrón. Leyenda visible en la matriz.

## 11. Animaciones

Derivadas del paso actual: el foco de la regla recorre la columna, la celda cambia de `·` a su estado, una incidencia
aparece en la bandeja y la métrica se actualiza con su delta. Con movimiento reducido se muestra el estado final del
paso. Sin animaciones decorativas.

## 12. Sincronización con código

Visor compartido `CodeListing`. Cada regla tiene listado en Pandas, SQL (dialecto declarado: PostgreSQL) y, cuando
corresponde, Pandera; el seudocódigo se rotula como tal. La línea activa es la de la regla en curso. El código es
ilustrativo y lo dice.

## 13. Explicaciones contextuales

Cada operación muestra: entrada, regla, condición, valor observado, resultado, evidencia, impacto sobre las métricas,
código, explicación y posible tratamiento. Se generan desde el resultado del motor (`content/explain.ts`).

## 14. Métricas

Por control (`metrics.ts`): definición, numerador, denominador, unidad (%), alcance (registros de `ventas`), momento
(instante de evaluación), regla, no evaluables por estado, cobertura, umbral e interpretación generada.

| Control | Cumplen | Evaluables | Resultado | Cobertura |
|---|---:|---:|---:|---:|
| Completitud del correo (CMP-01) | 9 | 10 | 90 % | 100 % |
| Validez del importe (VAL-01) | 9 | 10 | 90 % | 100 % |
| Unicidad por duplicados excedentes (UNQ-01) | 9 | 10 | 90 % | 100 % |
| Integridad referencial (INT-01) | 9 | 10 | 90 % | 100 % |
| Exactitud del importe (ACC-01) | 4 | 5 | 80 % | 50 % |
| Oportunidad (TIM-01) | 9 | 10 | 90 % | 100 % |
| Consistencia de ciudad (CON-01) | 8 | 9 | 88,89 % | 90 % |

Son resultados de controles concretos, no mediciones exhaustivas de cada dimensión. Unidades separadas: celdas,
incidencias, registros afectados, grupos duplicados. Índice ponderado y su fórmula en
[data-quality/reglas-y-metricas.md](../data-quality/reglas-y-metricas.md).

## 15. Incidentes

Anomalías declarativas del generador (faltantes, inválidos, duplicados, duplicados contradictorios, inconsistencias,
errores referenciales, datos desactualizados, atípicos, errores de etiqueta, cambio de esquema, distribución y
solapamiento), con manifiesto. Variantes de capítulo para referencias caídas (ERROR), umbrales y precedencias.

## 16. Preguntas formativas

Banco en `content/questions.ts` con objetivo, contexto, respuesta, justificación, errores frecuentes y demostración
(capítulo y variante reales). En Evaluación el candado oculta explicaciones, veredictos de idoneidad, interpretaciones
y el manifiesto; deja visibles los datos y las evidencias necesarias para resolver (valores, identificadores de regla).

## 17. Accesibilidad

Teclado completo; la matriz es una tabla con encabezados de fila y columna y celdas con nombre accesible («R03,
CMP-01: falla»); foco visible; anuncio al pausar; movimiento reducido; fuente 85–140 %; axe-core en los estados
principales. Sin declaración de conformidad WCAG solo con pruebas automáticas.

## 18. Rendimiento

Benchmarks de 10, 100, 500, 2.000, 5.000 y 10.000 (experimental) registros: generación, perfilamiento, validación,
indicadores, matriz, retroceso, configuración, remediación y ML. La capacidad oficial se fija con las mediciones
(no se reutilizan las de otros simuladores).

## 19. Pruebas

Dominio (`tests/dq-*.test.ts`), módulo y contrato, E2E (`e2e/dq*.spec.ts`) en Chromium y WebKit, resoluciones y axe.
Regresión completa de los tres simuladores al cierre.

## 20. Criterios de aceptación

Los del estándar (§20) y la *Definition of Done* de la Fase 4.

## Limitaciones conocidas y decisiones abiertas

| Id | Decisión |
|---|---|
| ARQ4-01 | `PlaybackController` sin cambios: cada capítulo es una lista de pasos |
| ARQ4-02 | No se importa nada de ETL vs. ELT; las piezas tabulares del ETL son de su dominio (operaciones de tubería). Solo se extrae a `shared` lo que no nombre un dominio y tenga dos consumidores reales (candidato: el campo numérico con confirmación diferida) |
| ARQ4-03 | Volumen lógico evaluado separado del renderizado en la matriz |
| ARQ4-04 | Reglas declarativas con operadores cerrados; sin expresiones ni código del usuario |
| ARQ4-05 | El índice global no excluye en silencio dimensiones sin evidencia: política explícita (bloquear, renormalizar con aviso, contar como 0) |
