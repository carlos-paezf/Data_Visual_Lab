# Linaje entre capas · Arquitectura Medallion

Código: `domain/lineage.ts` (`buildLineage`, `contributorsOf`, `impactOf`, `relatedOf`), tipos en `domain/types.ts`; vista del capítulo 13 en
`components/views/LineageView.tsx`; contenido en `content/chapters/ch13.ts`.

## Grafo

`buildLineage(state)` construye, a partir del lago, un grafo dirigido (del origen al derivado) con nodos y aristas. Se recalcula en cada consulta: no es un almacén aparte.

Nodos (`LineageNodeKind`): `bronze-record`, `silver-row`, `gold-row`, `indicator`, `rule`, `transformation`, `run`, `version`, `quarantine-entry`, `held`, `action`.
Identificadores deterministas (`nodeId`): `bronze:<rowId>`, `silver@<v>:<silverRowId>`, `gold:<producto>@<v>:<ciudad|registro>`, `indicator:<producto>@<v>:<id>`,
`rule:<regla>@<versión>`, `run:<runId>`, `version:silver@<v>`, `version:gold:<producto>@<v>`, `version:catalog:<v>`, `quarantine:silver@<v>:<entryId>`, `held:silver@<v>:<rowId>`, `action:<actionId>`.

| Relación | De → a | Rol |
|---|---|---|
| `derived-from` | Bronze → Silver; Silver → fila de detalle; total y transacciones → promedio; corrección en Bronze → transformación | contribuyente |
| `aggregated-into` | Fila de Silver → fila de Gold; fila de Gold → indicador | contribuyente |
| `validated-by` | Regla → fila de Silver | contribuyente |
| `transformed-by` | Catálogo → fila de Silver; agregación → fila de Gold | contribuyente |
| `produced-by` | Ejecución → versión, fila o acción | contribuyente |
| `version-of` | Fila o entrada → su versión | contribuyente |
| `corrected-by` | Corrección → fila de Silver | **relacionado** |
| `duplicate-of` | Bronze duplicado → fila ganadora | **relacionado** |
| `rejected-by` | Entrada de cuarentena o registro retenido → regla o condición | **relacionado** |
| `restored-from` | Versión de origen → acción de restauración | contribuyente |
| `rolled-back-to` | Acción de rollback → versión destino | **relacionado** |

Las relaciones `related` (`RELATED_RELATIONS`) no aportan valor al resultado: se rotulan «relacionado» y quedan fuera de contribuyentes e impacto por defecto
(`includeRelated` las incluye).

## Consultas

- `contributorsOf(grafo, id, { confirmedOnly?, includeRelated? })`: ascendientes transitivos (registros de Bronze, filas de Silver, reglas, catálogo, ejecuciones).
- `impactOf(grafo, id, …)`: descendientes transitivos: qué filas de Silver, de Gold, indicadores y versiones cambian si el registro cambia.
- `relatedOf(grafo, id)`: vecinos por una arista «relacionado» en cualquier sentido.

Preguntas del capítulo 13 con cifras del caso: «¿de dónde sale el 175.000 de Bogotá?» se responde con R01 y R04 a través de Silver@1 y la agregación por ciudad;
«¿qué se ve afectado si R04 cambia?» lleva a la fila de Bogotá, al total (280.000), al promedio y a la versión `@1`. «¿Por qué no está R06?» se responde con la
entrada de cuarentena `Q-R06-R-FECHA-ESTRICTA` y su relación `rejected-by`.

## Confirmado, inferido y declarado

- **Confirmado** (`confirmed = true`): la arista está respaldada por evidencia registrada en la versión.
- **Inferido** (`confirmed = false`): se reconstruye a partir del manifiesto de una versión **purgada** por la retención (Bronze → versión, sin evidencia de fila).
  Con Silver@1 y Gold@1 purgados (variante `purgado`), el linaje de `@1` deja de llegar a las filas: se ve una arista inferida y la interfaz lo rotula.
- **Declarado**: la vista muestra además linaje de **tabla** y de **columna**, que **no** sale del grafo del motor (el motor no tiene nodos de columna); es una descripción declarada del
  escenario (qué columna de Bronze alimenta cuál de Silver y de Gold). Se rotula «declarado» para no presentarlo como evidencia (ver [limitaciones.md](limitaciones.md)).

La vista distingue los tipos de linaje (`tabla`, `columna`, `registro`, `ejecución`, `versión`) y dos direcciones (hacia atrás: de dónde viene; hacia adelante: qué impacta).

## Garantías que fijan las pruebas

- Todo registro de Bronze aparece en el grafo; toda fila de Silver tiene aristas `derived-from` desde Bronze y `validated-by` desde reglas (con la versión con que se produjo el Silver: `ruleVersions`).
- Una restauración la produce una **acción** (`action:ACT-nnn`), no la ejecución del original; un rollback no crea versión y se enlaza con `rolled-back-to`.
- Un registro **retenido** por un gate tiene nodo `held` y arista `rejected-by` hacia la condición bloqueante; no se confunde con la cuarentena.

## Qué no modela

Linaje de columna calculado por el motor, linaje entre sistemas externos, ni estándares como OpenLineage; el linaje de una versión purgada es una reconstrucción. Está en
[limitaciones.md](limitaciones.md).
