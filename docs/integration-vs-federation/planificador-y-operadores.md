# Planificador y operadores

## Consulta tipada

No hay SQL arbitrario. La consulta es una estructura (`Query`): hechos (UNION ALL de tablas con correspondencia de
columnas), dimensión y join, filtro sobre los hechos, filtro sobre la dimensión, agrupación, agregados, rótulo para
el grupo sin correspondencia y orden. El SQL y el Python que se muestran se generan desde esa estructura (`code.ts`).

Validaciones (código `bad-query`, `unknown-column`, `unknown-source`, `unmapped-column`): al menos una tabla de hechos;
columnas existentes; join y dimensión juntos; orden por una columna del resultado; agregados con nombres únicos;
filtro de dimensión sobre una columna declarada.

## Operadores (`operators.ts`)

| Operador | Entradas → salida | Semántica |
|---|---|---|
| Scan | tabla → relación | Lee la versión vigente en el instante de lectura; con columnas = proyección en origen |
| Filter | relación → relación | Comparación con NULL nunca verdadera |
| Project | relación → relación | Selección y renombrado al modelo canónico |
| Union All | n relaciones → relación | Conserva duplicados; exige el mismo esquema |
| Join | 2 relaciones → relación | Hash join por igualdad; N:M multiplica; clave NULL no empareja; tipos distintos → error |
| Aggregate | relación → relación | `full`, `partial` (parciales combinables) o `final` (combina parciales) |
| Sort | relación → relación | Estable; NULL al final |
| Transfer | relación → relación | Mueve datos por la red; mide bytes |
| Materialize | relación → tabla del DWH | Copia física con la versión leída |
| Cache Read / Cache Write | relación | Se resuelven en `cache.ts` |

Cada nodo del plan declara entradas, salida (en la traza), ubicación (`source`, `network`, `federation-engine`,
`warehouse`, `cache`), sistema y fase (`load` o `query`).

## Planes

- **Federación**: por cada fuente de hechos, Scan → [Filter] → [Project] → [Agregación parcial] → Transfer → (lo no
  delegado en el motor). Después UNION ALL, la rama de la dimensión, JOIN, agregación final y Sort en el motor federado.
- **Integración**: fase de carga (Scan completo, Transfer al DWH, Project al modelo canónico, UNION ALL, Materialize
  `fact_sales` y `dim_customer`) en el instante de sincronización; fase de consulta íntegra en el DWH.

## Decisiones registradas

El plan lleva `decisions`: cada delegación rechazada y su motivo, por ejemplo:
- «ERP: no agrega; su agregación parcial corre en el motor federado».
- «Agregación no delegada: COUNT_DISTINCT(...) no se puede combinar».

Una agregación no se delega antes de un filtro que no se pudo delegar.

## Tiempo

Inicio de un nodo = máximo de los finales de sus entradas. La latencia es el camino crítico, no la suma: `sumOfWorkMs`
se informa aparte para contrastarla.
