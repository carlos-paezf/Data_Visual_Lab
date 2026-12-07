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

## Diferencia semántica que impide delegar

Una fuente puede declarar `capabilities.collation = 'ci-ai'`: compara texto sin distinguir mayúsculas ni tildes, mientras
el motor federado compara en binario. Delegar un filtro de texto a esa fuente devolvería otras filas, aunque el conector
«admita» el operador. Por eso el planificador comprueba la semántica además de la capacidad (`semanticsOk`):

- filtro de texto + fuente `ci-ai` → no se delega; se filtra en el motor y el plan registra la decisión;
- filtro numérico, o fuente `binary` → se delega con normalidad;
- `pushdown.ignoreSemantics` delega de todos modos. Existe solo para mostrar el error: el plan lo rotula como
  «configuración insegura» y el resultado deja de coincidir con la referencia.

Escenario (`semanticCatalog()` + `bogotaSales()`): el CRM es `ci-ai` y C03 quedó capturado como «bogota». La consulta
filtra la ciudad «Bogotá». Con el planificador correcto, federación e integración dan 2 transacciones y 175.000, igual
que la referencia independiente. Delegando de forma insegura aparece además un grupo «bogota» con T004 (40.000).
En el ejecutor, un filtro en origen usa la semántica de la fuente; en el motor, la binaria. Pruebas:
`tests/ivf-semantics.test.ts`.
