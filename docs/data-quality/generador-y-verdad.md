# Generador sintético y verdad de referencia (`generator.ts`, `detection.ts`)

## Generador (`dq-gen-2`)

`generateDataset(params)` produce, con semilla, una tabla de ventas con su CRM y su facturación, y un **manifiesto**
independiente del motor de reglas: qué anomalía se inyectó, en qué registro y columna, y qué reglas deberían
detectarla (`expectedRules`).

- Registros base N entre 10 y 10.000; las copias de duplicados se suman encima.
- Tasas 0–1 por tipo: ausentes, inválidos, duplicados, contradictorios, inconsistentes, huérfanos, desactualizados,
  atípicos, inexactos; cobertura de facturación; solapamiento entre anomalías.
- **Recompras legítimas** (`lookalikeRate`, por defecto 0): copias con la misma clave de negocio y otro pedido.
  Son benignas (`benign: true`, sin reglas esperadas): UNQ-01 las marca y cuentan como **falsos positivos**.
- `sanitizeParams` nunca falla: acota y devuelve **ajustes** (pedido / aplicado / motivo) con origen `input`
  (fuera de rango), `capacity` (no hay registros elegibles suficientes) o `rounding` (tasa × N no es entero).
- Variante de esquema: retira una columna y declara qué reglas deberían dar `ERROR`.

## Comparación con la verdad (`compareDetections`)

| Unidad | Universo | Positivo |
|---|---|---|
| `pair` | registro × regla esperada | la celda da FAIL |
| `record` | registro | alguna regla da FAIL |

Devuelve VP, FP, FN, VN, precisión, sensibilidad y F1 (`null` si el denominador es 0, nunca 0 % por defecto).
Informa aparte:

- **Enmascaradas**: anomalías esperadas cuya celda dio `UNKNOWN` o `NOT_APPLICABLE` (p. ej. un huérfano sin correo).
- **Sin regla**: anomalías que ninguna regla del conjunto puede ver (p. ej. atípicos).
- **Excluidas por ERROR** (`excludedError`): en la unidad registro, los registros cuyas reglas esperadas dieron todas
  `ERROR` no se cuentan como acierto ni como fallo.

Las entradas benignas no forman parte de la verdad.

Límite: la comparación usa las 7 reglas base; FAIL de otras reglas contarían como FP. Los capítulos de verdad de
referencia evalúan solo las reglas base.

Pruebas: `tests/dq-generator.test.ts`.
