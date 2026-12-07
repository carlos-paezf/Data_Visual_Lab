# Escenarios y capítulos

Empresa ficticia de comercio electrónico; importes en COP; correos en `example.invalid`; fecha de evaluación fija
2026-11-30. Todos los datos son sintéticos.

## Escenario base

| Registro | Situación | Regla que lo marca |
|---|---|---|
| R01, R02, R09, R10 | Sin incumplimientos (R09 sin teléfono: opcional) | — |
| R03 | Sin correo e importe −45.000 | CMP-01, VAL-01 |
| R04 | Repite a R02 con otro número de pedido (reintento) | UNQ-01 (excedente; sobrevive R02) |
| R05 | Cliente C99 inexistente en el CRM | INT-01 (y CON-01 desconocido) |
| R06 | 150.000 frente a 105.000 facturados | ACC-01 |
| R07 | Actualizado el 12 de noviembre | TIM-01 |
| R08 | Cali frente a Bogotá en el CRM | CON-01 |

Facturación cubre solo 5 pedidos (cobertura de exactitud 50 %). La variante «Referencia caída» retira la tabla de
facturación: ACC-01 pasa a ERROR en todas sus celdas y deja de producir incidencias.

## Capítulos

| N.º | Título | Programa | Variantes | Objetivo observable |
|---|---|---|---|---|
| 1 | Fundamentos | reglas | — | Mismo dataset, distinto propósito, distinta aptitud |
| 2 | Data Profiling | perfil | Ventas, Clientes | Hallazgo estadístico ≠ incumplimiento |
| 3 | Completitud | reglas (+FMT-02) | — | Nulo obligatorio, opcional (no aplica) y vacío |
| 4 | Validez | reglas | — | Válido e inexacto (R06) frente a inválido (R03) |
| 5 | Exactitud | reglas | — | 80 % sobre el 50 % |
| 6 | Unicidad | reglas | — | 1 excedente frente a 2 registros en grupo |
| 7 | Consistencia | reglas | — | R05 no evaluable; la maestra también puede fallar |
| 8 | Oportunidad | reglas | 7 días, 30 días, evaluar el 7 dic | El umbral y el instante cambian el veredicto |
| 9 | Integridad | integridad | restricciones, detección, cascada, nulo | Impedir frente a detectar |
| 10 | Motor de reglas | reglas | por regla, por celda, referencia caída | FAIL frente a ERROR |
| 11 | Índices | reglas (índice) | renormaliza, cero, bloquea, sin bloqueantes | Índice alto con bloqueante incumplida |
| 12 | Causa raíz | causa | cadena del CRM, incidencias | Síntoma, causas e hipótesis |
| 13 | Remediación | remediación | responsable, imputar, excluir todo | Mejorar una dimensión puede empeorar otra |
| 14 | Calidad para ML | modelo | moderada, sin contaminación, experimental, fuerte | El tratamiento no siempre mejora; la fuga invalida |
| 15 | Gobernanza | gobernanza | R06, R07, R08, R05 | Etapas, roles y responsabilidad |
| 16 | Laboratorio | generador | par, registro, solapadas, esquema, capacidad | Precisión y sensibilidad frente a verdad de referencia |
