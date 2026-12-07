# Reglas, métricas e índice

## Reglas declarativas (`rules.ts`)

Una regla es un objeto de datos con un operador de un conjunto cerrado (`notNull`, `type`, `pattern`, `range`,
`inSet`, `unique`, `exists`, `matchesReference`, `consistentWith`, `maxAge`, `compare`) y condición opcional
`when`. No hay código arbitrario, `eval` ni SQL introducido por el usuario (ARQ4-04). Los patrones son expresiones
fijas indexadas por nombre.

Cada regla declara: identificador `AAA-00`, dimensión, tabla, columnas, severidad, si es bloqueante, umbral,
política de tratamiento, propietario, steward y versión. `validateRule` rechaza en español: columnas o tablas
inexistentes, rangos no finitos o invertidos, patrones desconocidos, conjuntos vacíos, días negativos, tolerancias
negativas y referencias no disponibles. Una regla inválida no detiene la evaluación: sus celdas quedan en `ERROR`.

## Métricas (`metrics.ts`)

| Campo | Definición |
|---|---|
| Numerador | celdas `PASS` |
| Denominador | celdas `PASS` + `FAIL` |
| Valor | numerador / denominador; denominador 0 → «no calculable» (nunca 0 % ni 100 %) |
| Cobertura | (`PASS` + `FAIL`) / celdas de la regla |
| Cumple umbral | valor ≥ umbral de la regla (o nulo si no es calculable) |

`UNKNOWN`, `NOT_APPLICABLE` y `ERROR` no cuentan como cumplimiento. El resumen separa incidencias (pares
registro–regla en `FAIL`) de registros afectados.

## Índice global (`qindex.ts`)

`I = (Σ wᵢ·sᵢ) / Σ wᵢ` sobre las dimensiones con evidencia suficiente. Configuración saneada: pesos 0–100 (no
finitos → valor por defecto), proporciones 0–1.

| Política sin evidencia | Efecto | Estado |
|---|---|---|
| Repartir (`renormalize`) | Se excluye la dimensión y se reparten los pesos; se informa el peso con evidencia | parcial |
| Cero (`zero`) | La dimensión cuenta como 0 | parcial |
| Bloquear (`block`) | No se calcula | no calculable |

Ninguna exclusión es silenciosa (ARQ4-05): cada una figura en `reasons`, incluidas las dimensiones con peso 0
(`zeroWeight`) y el caso «todos los pesos son 0». Con valores por defecto el índice es 89,81 % parcial (exactitud
con cobertura 50 % < 60 %) y el veredicto es «no apto» porque VAL-01, UNQ-01 y ACC-01 son bloqueantes: un índice
alto no compensa una regla bloqueante.

| Veredicto del índice | Cuándo (por prioridad) |
|---|---|
| no apto | Una bloqueante con FAIL (aunque el índice no se calcule), un umbral de dimensión incumplido o índice < mínimo global |
| no calculable | Sin valor por la política o por pesos en 0 |
| no concluyente | Una bloqueante sin FAIL visible pero sin evidencia: celdas en ERROR, sin evaluables o cobertura < mínimo (`inconclusive`) |
| apto con reservas | Índice parcial (renormalizado o con ceros) |
| apto | Índice completo, sin bloqueantes ni umbrales incumplidos |

**Adecuación al propósito.** El mismo conjunto de datos es apto para segmentación y anomalías, apto con reservas
para ventas y no apto para finanzas ni para churn. La calidad depende del uso. Una regla del propósito que no está
en la evaluación nunca se omite: si es bloqueante, el veredicto es «no concluyente»; si no, «apto con reservas».
Ventas exige además VAL-01 = 100 % (un importe imposible desplaza la tendencia).
