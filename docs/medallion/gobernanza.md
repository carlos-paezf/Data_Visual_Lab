# Gobernanza y seguridad · Arquitectura Medallion

Código: `domain/governance.ts`, `domain/classification.ts`, `domain/authority.ts`, condición `GC-CLASIFICACION` en `domain/contracts.ts` y `domain/pipeline.ts`;
vista del capítulo 14 en `components/views/GovernanceView.tsx`. Todos los datos son ficticios (`cliente01@ejemplo.test`, `CC-0000001`).

## Decisión sobre los atributos restringidos

Los atributos restringidos **declarados** son **`email` y `documento`** (`RESTRICTED_ATTRIBUTES`, lista derivada de `ATTRIBUTE_CLASSIFICATION` y solo informativa). La política de depuración no usa esa lista: un atributo se minimiza y se depura si `classify(atributo) === 'restricted'`, lo que incluye cualquier atributo **no declarado** (falla cerrado; F7-G05). `email` y `documento` aparecen en el catálogo de clientes del CRM (`bronze.clientes_raw`) y nunca
en las ventas. `cliente` (el identificador `customerId`) se clasifica **`internal`**: es la clave de negocio que permite el cruce con el catálogo, y el dato personal del
escenario es el correo y el documento. Es una decisión del escenario, no una verdad general: en un caso real el identificador del cliente puede ser dato personal.
Lo registran la bitácora y el capítulo 14.

## Clasificación

Orden: `public` < `internal` < `restricted`. `classify(atributo)` devuelve la clasificación del catálogo `ATTRIBUTE_CLASSIFICATION`; un **atributo desconocido se trata
como `restricted`** (falla cerrado). Columnas por dataset: `DATASET_COLUMNS` (`bronze.ventas_raw`, `bronze.clientes_raw`, `bronze.correcciones`, `silver.ventas`, `gold.ventas_por_ciudad`,
`gold.ventas_detalle`). Columnas expuestas por defecto en Gold: `PRODUCT_COLUMNS` (el agregado no expone clientes; el detalle expone el token).

`GC-CLASIFICACION` (contrato `C-GOLD-CONSUMO`, severidad blocking) compara la clasificación más alta de las columnas expuestas por los productos con la autorizada.
Es **no exceptuable** y `validateContractSet` obliga a conservarla; una petición que exponga `email` en Gold se bloquea en el gate `gold→consumo` (incidente I18: `blocked`, la publicación `@1`
de 280.000 queda intacta).

## Minimización y seudonimización

- **Minimización** (`minimize`): Silver descarta los atributos restringidos; solo Bronze (y, mientras no se depure, el catálogo) conserva el valor original.
- **Seudonimización simulada** (`pseudonymize`): el token es `CLI-` + 8 caracteres de un hash determinista no criptográfico del identificador con una sal fija del escenario
  (`customerToken`). **No es anonimización**: quien conozca la sal o el identificador puede recomputarlo o reidentificar, y el motor lo dice (`PSEUDONYMIZATION_NOTE`).
- El detalle por transacción (`gold.ventas_detalle`) expone el token; el agregado `ventas_por_ciudad` no expone clientes.
- **Limitación declarada** (capítulo 14): Silver conserva `customerId` junto al token, de modo que la pseudonimización se aplica a lo que expone Gold, no a Silver.

## Roles y autoridad

Ocho roles (`ROLES`): Data Owner, Data Steward, Data Engineer, Data Custodian, Data Quality Analyst, Data Scientist, Auditor y Consumidor.

**Acceso de lectura** (`canAccess(rol, capa, dataset, columna?)` → `allow` | `masked` | `deny` con motivo):

| Rol | Capas con payload | Atributos restringidos | Detalle por transacción |
|---|---|---|---|
| Data Owner | Bronze, Silver, Gold | allow | Sí |
| Data Custodian | Bronze, Silver, Gold | allow | Sí |
| Data Steward | Bronze, Silver, Gold | masked | Sí |
| Data Engineer | Bronze, Silver, Gold | masked | Sí |
| Data Quality Analyst | Bronze, Silver, Gold | masked | Sí |
| Data Scientist | Silver, Gold | deny | Sí |
| Auditor | Bronze, Silver, Gold (payload no restringido) y metadatos | deny | Sí |
| Consumidor | Solo `gold.ventas_por_ciudad` | deny | **No** (`ventas_detalle` denegado) |

Principios: el acceso a Gold **no concede** acceso a Bronze; la política sigue al atributo y se aplica **también a las copias** de cada capa; un rol, capa o dataset desconocido
se deniega por defecto; los metadatos (`metadata`, `receipts`, `manifest`) no incluyen payload restringido. `maskValue` muestra el valor enmascarado (primera y última letra).

**Acciones privilegiadas** (`canPerform(rol, acción)`):

| Acción | Roles autorizados |
|---|---|
| `authorize-exception` | Data Owner, Data Steward |
| `retention-delete-attributes` | Data Owner, Data Custodian |
| `retention-purge` | Data Owner, Data Custodian, Data Engineer |
| `rollback`, `restore` | Data Owner, Data Steward, Data Engineer |

Auditor, Consumidor y Data Scientist nunca modifican el lago ni autorizan excepciones. Toda acción exige responsable con autoridad, motivo no vacío e instante válido, y deja una
`LakeAction` (`ACT-nnn`) con la evidencia (identificador y hash).

## Retención y eliminación controlada

- `applyBronzeRetention(estado, keepVersions, actor)`: elimina todo atributo restringido (`classify(k) === 'restricted'`, incluidos los no declarados; hoy `email` y `documento` en los datos del escenario) de las filas de Bronze **fuera** de las últimas `keepVersions` versiones y de los catálogos asociados; cada
  fila depurada conserva `redaction` con los atributos eliminados y el **hash del payload original** como evidencia; también depura las copias de esos atributos en las peticiones
  guardadas de las ejecuciones (R2-06), salvo las de filas cuyo payload sigue vigente. Lo que se depura no se recupera: queda la prueba del hecho, no el dato.
- `applyLayerRetention(estado, { silverKeepLast, goldKeepLast }, actor)`: purga el contenido de versiones antiguas de Silver y Gold (ver [versionado.md](versionado.md)).
- La depuración cambia la huella de configuración (`redaction`): una reconstrucción desde Bronze depurado no es comparable con la anterior (ver [reprocesamiento.md](reprocesamiento.md)).

## Qué se muestra en el capítulo 14

Matriz rol × capa × atributo, clasificación por columna, simulación de minimización y de seudonimización, acciones privilegiadas con autoridad, y el caso I18 (exposición de `email`).
El capítulo 14 y su vista dicen explícitamente que es una simulación didáctica: no sustituye un sistema de control de acceso real, no gestiona claves ni auditoría criptográfica y no es una evaluación legal del tratamiento de datos personales.
