# Dimensiones de calidad

Siete dimensiones, cada una medida por reglas declarativas (`rules.ts`). Una dimensión no se «mide» en abstracto:
se mide con una regla concreta, sobre un ámbito concreto y con una referencia concreta.

| Dimensión | Pregunta | Regla base | Necesita referencia | Ejemplo en el escenario |
|---|---|---|---|---|
| Completitud | ¿Está el valor que el uso exige? | CMP-01 (email obligatorio) | No | R03 sin correo |
| Validez | ¿Cumple formato, tipo, rango o dominio? | VAL-01 (importe ≥ 0) | No | R03 importe −45.000 |
| Exactitud | ¿Coincide con la realidad? | ACC-01 (importe = facturación) | Sí: fuente autorizada | R06 150.000 frente a 105.000 facturados |
| Unicidad | ¿Cada hecho aparece una sola vez? | UNQ-01 (atributos de negocio) | No | R04 repite a R02 con otro pedido |
| Consistencia | ¿Coincide con otra representación del mismo dato? | CON-01 (ciudad = CRM) | Sí: otro sistema | R08 Cali frente a Bogotá en el CRM |
| Oportunidad | ¿Está suficientemente actualizado para el uso? | TIM-01 (≤ 7 días) | Fecha de evaluación | R07 actualizado hace 18 días |
| Integridad | ¿Se sostienen las relaciones? | INT-01 (cliente existe) | Sí: tabla relacionada | R05 con cliente C99 inexistente |

## Distinciones que el simulador hace explícitas

- **Válido no es exacto.** R06 tiene un importe válido (positivo, entero) y aun así es inexacto.
- **Nulo no siempre es error.** El teléfono de R09 es opcional: ninguna regla lo exige y FMT-02 da `NOT_APPLICABLE`.
- **Atípico no es error.** En el perfil de `amount` solo −45.000 sale de las cercas de Tukey; 150.000 (el inexacto) no.
- **Sin referencia no hay veredicto.** Exactitud solo evalúa 5 de 10 registros (cobertura 50 %); los demás son `UNKNOWN`.
- **Consistente no es correcto.** Dos sistemas pueden coincidir y estar ambos equivocados.
- **Oportunidad depende del uso y de la fecha.** Con umbral de 30 días o evaluando el 7 de diciembre, el mismo dato cambia de veredicto.
- **Unicidad tiene dos recuentos.** 1 grupo con 2 registros, pero 1 solo excedente: «registros en grupos» ≠ «duplicados a eliminar».
