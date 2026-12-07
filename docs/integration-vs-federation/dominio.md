# Dominio — Integración vs. Federación

Código: `src/simulations/integration-vs-federation/domain/`. Puro, determinista, sin React, sin reloj real, sin red.

| Archivo | Responsabilidad |
|---|---|
| `types.ts` | Tipos: relación, fuente, capacidades, consulta tipada, plan, traza, instantánea, métricas, contexto |
| `catalog.ts` | Fuentes simuladas, escenario obligatorio, `stateAt` (estado por instante a partir de un registro de cambios) |
| `operators.ts` | Operadores relacionales con semántica SQL |
| `planner.ts` | Planificador educativo: plan físico de integración o federación, delegación según capacidades |
| `execute.ts` | Ejecutor por dependencias: traza, tiempos (camino crítico), bytes, instantánea, políticas ante fuentes caídas |
| `reference.ts` | Referencia independiente (bucles simples) para verificar equivalencias |
| `freshness.ts` | Vigencia y consistencia: 9 variantes |
| `cache.ts` | Caché con TTL e invalidación; materialización ninguna/parcial/completa |
| `security.ts` | Seguridad educativa: RBAC, columna, fila, enmascaramiento, auditoría, revocación, exposición |
| `lineage.ts` | Linaje de procedencia, ejecución y versión |
| `incidents.ts` | 18 incidentes con políticas |
| `costs.ts` | Comparación de costos por horizonte (unidades ilustrativas) |
| `summary.ts` | Totales del indicador |
| `code.ts`, `joins.ts`, `pushdownLab.ts` | Código sincronizado, joins distribuidos y laboratorio de delegación |

## Separación de responsabilidades

Dominio (tipos y catálogo) → planificación (`planner.ts`) → ejecución (`execute.ts`) → métricas (dentro de la traza y
`costs.ts`) → reproducción (la traza completa se calcula de una vez; la interfaz recorre prefijos) → renderizado,
animaciones y explicaciones (interfaz y `content/`). La interfaz nunca recalcula cifras: lee la traza.

## Invariantes

- **Equivalencia**: con la misma instantánea, integración = federación = referencia, con cualquier combinación de
  delegación (`tests/ivf-domain.test.ts`, prueba 7).
- **Inmutabilidad**: ningún módulo muta el catálogo; `stateAt` construye copias (prueba 29).
- **Determinismo**: la misma configuración produce la misma traza serializada (prueba 27).
- **Dependencias**: inicio de un nodo = máximo de los finales de sus entradas (prueba 13).
- **Completitud**: un resultado parcial lleva `status: 'partial'` y `missing`; una fuente caída no produce filas vacías
  presentadas como completas.
