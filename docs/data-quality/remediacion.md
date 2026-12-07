# Remediación trazable (`remediation.ts`)

Cada acción produce una versión nueva del dataset; el original no cambia. Tras cada acción se revalida con el mismo
motor. El resultado técnico (PASS/FAIL…) y el tratamiento (OPEN, QUARANTINED…) se guardan por separado.

## Antes de actuar (si falla, la acción queda en la bitácora como rechazada y nada cambia)

1. La regla existe y la estrategia es conocida.
2. El actor es un rol conocido con la capacidad `correct-data` (steward o ingeniería).
3. Hay un motivo no vacío.
4. El par registro–regla tiene una incidencia de la evaluación original en `OPEN` o `UNDER_REVIEW`.
5. El registro sigue en la versión publicada.
6. Imputación y reprocesamiento: la columna existe, no es el identificador y el valor es del tipo de la columna
   (números finitos).

## Estrategias

| Estrategia | Condición | Procedencia | Tratamiento |
|---|---|---|---|
| Corrección con evidencia | Solo reglas de exactitud con referencia autorizada y una única fila de referencia | confirmado* | REMEDIATED* |
| Normalización | Texto que corresponde a un único valor canónico | confirmado* | REMEDIATED* |
| Imputación (mediana/media/constante) | Valores válidos con los que estimar | estimado / supuesto | REMEDIATED* |
| Deduplicación | El registro es excedente del grupo | — | REMEDIATED |
| Exclusión | — | — | CLOSED (cerrada sin remediar) |
| Cuarentena | — | — | QUARANTINED |
| Solicitud a la fuente | — | sin cambio / no recuperable | UNDER_REVIEW |
| Reprocesamiento con la fuente | Valor corregido recibido | confirmado* | REMEDIATED* |
| Excepción | Aprueba propietario o negocio; la regla no es bloqueante | — | ACCEPTED_EXCEPTION (el FAIL se mantiene) |

\* Si la revalidación no da PASS, el tratamiento vuelve a `OPEN` y la procedencia pasa a «no verificado».

En una inconsistencia (CON-01) no se sabe qué fuente es la correcta: la corrección con evidencia se rechaza.
Exclusión, cuarentena y deduplicación arrastran las demás incidencias abiertas del registro.

## Planes del capítulo 13

| Plan | Efecto |
|---|---|
| Responsable | Corrige R06 con la factura, deduplica R04 (duplicado probable de R02), aparta R05 y R03, solicita a la fuente R08 y el correo de R03, excepción para R07. Baja consistencia y oportunidad al retirar registros que cumplían |
| Imputar | Completa R03 con un correo supuesto y una mediana estimada: las reglas pasan pero el dato no es más exacto |
| Excluir todo | 4 registros publicados con 100 % en todo: el indicador mejora y el negocio pierde la mayoría de ventas |

Pruebas: `tests/dq-treatment.test.ts`.
