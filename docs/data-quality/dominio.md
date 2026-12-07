# Dominio — Data Quality & Integrity

El dominio vive en `src/simulations/data-quality/domain/`. Es puro y determinista: no importa React, no lee el reloj ni usa aleatoriedad sin semilla. La interfaz solo representa lo que el dominio calcula.

| Archivo | Responsabilidad |
|---|---|
| `table.ts` | Tipos tabulares (`Row`, `Table`, `ColumnDef`) y `dayNumber` (fecha ISO → día UTC). |
| `types.ts` | Dimensiones, estados de validación y de tratamiento, severidad, roles, operadores de regla. |
| `dataset.ts` | Escenario base R01–R10, CRM, facturación, dominio de ciudades, fecha de evaluación fija (2026-11-30). |
| `rules.ts` | 7 reglas base + 5 extra, declarativas; `validateRule`. |
| `evaluate.ts` | Motor: una celda por registro × regla, grupos de duplicados, incidencias. |
| `metrics.ts` | Indicadores con numerador, denominador y cobertura; resumen; puntaje por dimensión. |
| `qindex.ts` | Índice global ponderado y adecuación al propósito. |
| `remediation.ts` | Estrategias de tratamiento con bitácora y revalidación. |
| `integrity.ts` | Escrituras DML contra restricciones o contra detección posterior. |
| `propagation.ts` | Cadena causal medida (CRM duplicado → JOIN 1:N → KPI inflado) y rastreo de incidencias. |
| `governance.ts` | Roles, permisos y ciclo de vida de 10 etapas derivado de la bitácora. |
| `profiling.ts` | Perfil por columna, cuartiles tipo 7, cercas de Tukey, comparación de perfiles. |
| `generator.ts` / `detection.ts` | Datos sintéticos con manifiesto independiente; comparación TP/FP/FN/TN. |
| `ml.ts`, `rng.ts` | Experimento de abandono (churn) con regresión logística; PRNG con semilla. |

## Estados

Validación (resultado técnico de una celda): `NOT_EVALUATED`, `PASS`, `FAIL`, `NOT_APPLICABLE`, `UNKNOWN`, `ERROR`.
Tratamiento (decisión sobre una incidencia): `OPEN`, `UNDER_REVIEW`, `QUARANTINED`, `REMEDIATED`, `ACCEPTED_EXCEPTION`, `CLOSED`.

Son ejes independientes. Una excepción aceptada no convierte FAIL en PASS: la celda sigue en FAIL y el tratamiento registra la decisión.

## Semántica de celdas

- Condición `when` falsa → `NOT_APPLICABLE`.
- Valor ausente en reglas de tipo, patrón, rango, dominio o existencia → `NOT_APPLICABLE` (la ausencia la mide completitud, no se cuenta dos veces). Excepción: si la columna es obligatoria y ninguna regla `notNull` del conjunto la vigila → `UNKNOWN` (la ausencia no puede quedar invisible).
- Referencia inexistente o ambigua → `UNKNOWN`. Fecha nula, ilegible o futura en oportunidad → `UNKNOWN`.
- Regla inválida → todas sus celdas `ERROR`, con el mensaje en `ruleErrors`. Es inválida si: falta la columna o la tabla; el operador, comparador, precedencia o dominio son desconocidos o mal formados; el operador no admite el tipo de la columna; la severidad, el propietario o el steward no son válidos; su identificador está repetido en el conjunto; o la tabla tiene identificadores de registro nulos o repetidos.
- Cada celda e incidencia guarda la versión de la regla que la produjo (`ruleVersion`).
- Indicador = PASS / (PASS + FAIL). `UNKNOWN`, `NOT_APPLICABLE` y `ERROR` no son cumplimiento; cobertura = (PASS + FAIL) / registros a los que la regla aplica (sin `NOT_APPLICABLE`). Denominador cero → «no calculable».

## Escenario base (verificado en `tests/dq-domain.test.ts`)

10 registros, 7 incidencias, 6 registros afectados (R03 tiene dos), 4 limpios, 60 % afectados. Completitud, validez, integridad y unicidad 9/10; exactitud 4/5 = 80 % con cobertura 50 %; oportunidad 9/10; consistencia 8/9 = 88,89 % (R05 no evaluable). Unicidad informa por separado 1 grupo, 2 registros en grupo y 1 excedente.

## Integridad (`integrity.ts`)

Seis operaciones (dos de entidad, una de dominio, dos referenciales, una de negocio) sobre cuatro ventas válidas. Con restricciones se rechazan y los datos no cambian; con `ON DELETE CASCADE` se pierde R02 y con `SET NULL` queda sin cliente (exige una FK anulable: conserva la integridad referencial a costa de la completitud). Sin restricciones todo se acepta y el control posterior encuentra seis violaciones. Simplificación: sin transacciones ni concurrencia.

## Causa raíz (`propagation.ts`)

Con C02 duplicado en el CRM, el JOIN produce 9 filas para 9 ventas: una sobra por C02 y otra falta por el huérfano R05 (INNER JOIN). Medellín reporta 280.000 frente a 160.000 reales; el total 745.000 frente a 685.000. Los nodos separan síntoma, causa inmediata, causa raíz e hipótesis; la migración y la decisión de negocio se rotulan como hipótesis porque los datos no las demuestran.

## Gobernanza (`governance.ts`)

Ocho roles genéricos con permisos. Solo propietario y negocio aprueban excepciones (coincide con `EXCEPTION_APPROVERS`); auditoría no modifica datos. Toda acción de remediación exige un rol con la capacidad `correct-data` y un motivo. El ciclo de 10 etapas se deriva de la bitácora: el custodio funcional define la regla; una incidencia sin tratar se detiene en «Analizar la causa»; el cierre lo ejecuta el propietario de la regla y lo verifica auditoría; una excepción cierra el tratamiento pero no el FAIL técnico.
