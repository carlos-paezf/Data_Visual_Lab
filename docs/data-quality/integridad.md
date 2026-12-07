# Integridad: impedir frente a detectar (`integrity.ts`)

Cuatro ventas válidas (R01, R02, R09, R10) y cuatro restricciones: `pk_ventas` (entidad), `ck_amount` (dominio),
`fk_customer` (referencial) y `ck_dates` (negocio). Seis operaciones DML:

| Op | Sentencia | Integridad |
|---|---|---|
| op1 | INSERT con `record_id` repetido (R10) | entidad |
| op2 | INSERT con `record_id` nulo | entidad |
| op3 | UPDATE de R01 a −20.000 | dominio |
| op4 | INSERT con cliente C77 inexistente | referencial |
| op5 | UPDATE de `updated_at` de R02 al 2026-11-20 (anterior a la venta) | negocio |
| op6 | DELETE del cliente C02 | referencial |

| Modo | Resultado |
|---|---|
| Restricciones + `RESTRICT` | Las seis se rechazan con el nombre de la restricción; los datos no cambian |
| Restricciones + `CASCADE` | op6 borra también la venta R02 de C02 |
| Restricciones + `SET NULL` | op6 deja R02 sin cliente. Exige que la FK admita nulos: se conserva la integridad referencial y se pierde completitud |
| Detección posterior | Todo se acepta; el control encuentra seis violaciones después |

Simplificación declarada: sin transacciones, concurrencia ni diferimiento de restricciones.

Pruebas: `tests/dq-integrity.test.ts`.
