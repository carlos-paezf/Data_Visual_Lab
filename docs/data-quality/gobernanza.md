# Gobernanza de la calidad (`governance.ts`)

## Roles (genéricos)

| Rol | Puede |
|---|---|
| Propietario de datos | aprobar umbrales y excepciones, consumir |
| Custodio funcional (steward) | definir reglas, analizar causas, corregir datos |
| Custodio técnico | operar la plataforma |
| Ingeniería de datos | operar, corregir datos, analizar causas |
| Analista | consumir, analizar causas |
| Ciencia de datos | consumir, analizar causas |
| Auditoría | auditar (no modifica datos) |
| Negocio | aprobar excepciones, consumir |

La remediación hace cumplir estos permisos: toda acción exige `correct-data` y la excepción, además, un aprobador
con `approve-exception`. Una regla bloqueante no admite excepción.

## Ciclo de vida de una incidencia (10 etapas)

Definir la regla (steward) → Medir → Detectar (ingeniería) → Registrar → Priorizar (steward) → Asignar responsable
(propietario de la regla) → Analizar la causa (steward) → Tratar (quien ejecuta la acción) → Revalidar (ingeniería)
→ Cerrar y monitorear (propietario de la regla; verifica auditoría).

Todo se deriva de la bitácora de remediación. Una incidencia sin tratar se detiene en «Analizar la causa». Si la
revalidación da FAIL, no se cierra. Una excepción aceptada cierra el tratamiento, no el FAIL técnico.

Simplificación: los roles son genéricos; no modelan una organización concreta ni RACI completo.

Pruebas: `tests/dq-integrity.test.ts` (gobernanza) y `tests/dq-module.test.ts`.
