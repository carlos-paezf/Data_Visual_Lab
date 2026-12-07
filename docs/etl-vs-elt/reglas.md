# ETL vs. ELT: reglas y opciones de diseño

Catálogo `RULES` de `src/simulations/etl-vs-elt/domain/rules.ts` y opciones `Options` de `domain/types.ts`.
Las reglas son las mismas para ETL y ELT. El orden en que se aplican está en [motor](motor.md); los registros
del escenario base que cada una aparta, en [escenarios](escenarios.md).

## Estructura de una regla

`Rule = { id, label, kind, field, statement, issue, remedy }`.

- `kind`: `technical` (validación de ingestión: estructura, formato, conteo de control) o `business` (decisión
  del negocio: qué es una venta válida, qué registro prevalece).
- `issue`: tipo de incidencia (`IssueKind`) que produce su incumplimiento.
- `remedy`: posible corrección, que la cuarentena muestra junto al registro.
- `ruleById(id)` lanza un error si la regla no existe.

## Catálogo

| Id | Etiqueta | Tipo | Paso | Qué comprueba | Qué hace con el registro |
|---|---|---|---|---|---|
| `CTRL_COUNT` | Conteo de control del lote | técnica | 1 | Registros recibidos = total declarado por la fuente | Aparta el lote completo en cuarentena (incompleto) |
| `SCHEMA_FIELDS` | Columnas esperadas | técnica | 3 | El lote trae las columnas acordadas y el importe llega como texto | Con `schemaPolicy = 'reject'`, cuarentena (incompleto) |
| `REQUIRED` | Campos obligatorios | técnica | 4 | Los cuatro campos canónicos existen y tienen valor | Cuarentena (incompleto), o lo que indique `nullPolicy` |
| `AMOUNT_FORMAT` | Importe con formato colombiano | técnica | 5 | Entero con punto como separador de miles | Si cumple, convierte a entero (cambio de tipo); si no, cuarentena (inválido) |
| `AMOUNT_NON_NEGATIVE` | Importe no negativo | negocio | 6 | Importe ≥ 0 | Cuarentena (inválido) |
| `DATE_VALID` | Fecha existente | técnica | 7 | Formato `dd/mm/aaaa` y fecha real del calendario | Si cumple, escribe ISO 8601 (cambio de formato); si no, cuarentena (inválido) |
| `DEDUP_EXACT` | Duplicado exacto | negocio | 8 | Misma clave de negocio, mismo cliente, importe y fecha | Prevalece el primero adquirido; los demás quedan como `duplicate` |
| `DEDUP_CONFLICT` | Duplicado contradictorio | negocio | 8 | Misma clave de negocio con datos distintos | Según `conflictPolicy` |
| `CITY_NORMALIZE` | Normalización de ciudad | negocio | 9 | — | Reescribe la ciudad del catálogo (cambio de formato) |
| `CATALOG_UNIQUE` | Clave única en el catálogo | técnica | 10 | El cliente aparece una sola vez en el catálogo | Cuarentena (ambiguo), con las filas de catálogo en `related` |
| `FK_CUSTOMER` | Integridad referencial | negocio | 10 | El cliente existe en el catálogo | Cuarentena (pendiente de revisión) |
| `ENRICH_CITY` | Enriquecimiento con el catálogo | negocio | 11 | — | Asigna `city` desde el catálogo (cambio de contenido) |
| `OUT_CONSERVATION` | Conciliación de conteos | técnica | 12 | Todo registro adquirido tiene destino conocido | No aparta registros: bloquea o avisa (ver `outputGate`) |
| `OUT_UNIQUE` | Unicidad de la salida | técnica | 12 | Cada transacción aparece una vez en la salida | Igual que la anterior |
| `MANUAL_FIX` | Corrección manual documentada | negocio | 3 | — | Sustituye un valor con una `Correction` (cambio de contenido) |
| `IMPUTE_ZERO` | Imputación de importe | negocio | 4 | — | Con `nullPolicy = 'impute-zero'`, pone `'0'` en un importe sin valor |

Precisiones que salen del código:

- **`CTRL_COUNT`**: se compara `records.length` con `declared` por lote. La extracción queda en `warning`.
- **`SCHEMA_FIELDS`**: una columna cuenta como ausente solo si falta en **todos** los registros del lote. Un
  registro suelto sin un campo no es un cambio de esquema: lo detecta `REQUIRED` en el paso 4.
- **`REQUIRED`**: distingue campo ausente (`found: undefined`) de valor nulo o texto en blanco.
- **`AMOUNT_FORMAT`** (`parseAmountCOP`): acepta `100.000`, `-5.000`, `1.250.000`, `750` y números enteros;
  rechaza decimales, `12,5 mil`, `1.00`, `1e5` y texto libre.
- **`DATE_VALID`** (`parseDateStrict`): rechaza `31/11/2026`, `30/02/2026`, `2026-12-01` y `1/12/2026`; tiene en
  cuenta los años bisiestos.
- **`DEDUP_EXACT`**: la precedencia es el orden de `rid`. El duplicado conserva en `related` el registro que
  prevaleció.
- **`CATALOG_UNIQUE` y `FK_CUSTOMER`**: solo se evalúan con `joinMode = 'validated'`. Una `Decision` con acción
  `exception` permite publicar un registro sin cliente en el catálogo, con `city = null`.
- **`OUT_CONSERVATION` y `OUT_UNIQUE`**: `check-output` comprueba las dos condiciones, pero su `OpResult.ruleId`
  es siempre `OUT_CONSERVATION` y ninguna genera una `Issue`. `OUT_UNIQUE` existe en el catálogo y no aparece
  citada en ninguna traza.
- **`MANUAL_FIX`**: se aplica justo después de estandarizar; el registro corregido vuelve a pasar por todas las
  reglas siguientes. El valor original sigue en `native`.

## Versiones

Todas las reglas tienen versión 1 salvo la normalización de ciudades, que depende de `Options.ruleVersion`:

| Versión | `normalizeCity` | Ejemplo |
|---|---|---|
| v1 | Quita espacios sobrantes y pone mayúscula inicial en cada palabra, conservando las tildes | ` bogotá ` → `Bogotá` |
| v2 | Lo mismo y, además, la denominación oficial de la capital | ` bogotá ` → `Bogotá, D. C.` |

Los `CellChange` de `CITY_NORMALIZE` y `ENRICH_CITY` registran esa versión. `Issue.ruleVersion` vale siempre 1.

## Funciones auxiliares

| Función | Resultado |
|---|---|
| `typeOf(value)` | `ausente`, `nulo`, `entero` o `texto` |
| `isBlank(value)` | `true` si es `undefined`, `null` o texto vacío o en blanco |
| `maskEmail(email)` | Conserva la inicial y el dominio: `ana.c01@ejemplo.test` → `a***@ejemplo.test` |
| `cop(n)` | Importe como texto: `$280.000` |

## Opciones de diseño

`Options`, con los valores por defecto de `DEFAULT_OPTIONS`. Son comunes a las dos tuberías; solo `staging`
afecta únicamente a ETL y `keepRaw` únicamente a ELT.

| Opción | Valores (por defecto en negrita) | Efecto |
|---|---|---|
| `staging` | `none`, **`transient`**, `persistent` | Zona de aterrizaje de ETL. `none`: no hay copia y `land` se omite. `transient`: se purga tras la carga. `persistent`: conserva los originales |
| `keepRaw` | **`true`**, `false` | Si es `false`, ELT purga la zona Raw tras publicar |
| `schemaPolicy` | **`reject`**, `adapt`, `accept` | `reject`: aparta el lote con `SCHEMA_FIELDS`. `adapt`: resuelve la columna por su alias y admite el importe numérico. `accept`: no comprueba; una columna que falta aparece después como campo obligatorio ausente |
| `nullPolicy` | **`quarantine`**, `impute-zero`, `exclude` | `impute-zero` solo actúa sobre `amount`. `exclude` aparta el registro con la decisión `exclude` registrada |
| `conflictPolicy` | **`quarantine`**, `latest` | `quarantine`: todas las versiones a cuarentena (ambiguo). `latest`: prevalece el último adquirido y los demás quedan como `duplicate` |
| `dedupe` | **`true`**, `false` | Si es `false`, el paso 8 se omite y los duplicados siguen adelante |
| `joinMode` | **`validated`**, `inner`, `left` | `validated`: valida existencia y unicidad antes del JOIN. `inner`: sin validar; el registro sin cliente pasa a `dropped`. `left`: sin validar; se publica con `city = null` |
| `outputGate` | **`true`**, `false` | Si es `true`, una salida no conforme bloquea la publicación |
| `loadStrategy` | `insert`, `append`, `overwrite`, **`merge`** | Estrategia de carga (ver [motor](motor.md#estrategias-de-carga-applyload)) |
| `runs` | **`1`**, `2` | Segunda ejecución sobre los mismos lotes |
| `failure` | **`null`** o `{ stage, atomic, retry }` | Fallo simulado en extracción, transformación o carga |
| `piiControl` | `none`, **`mask`**, `drop` | Control del correo del catálogo al aterrizar: en claro, enmascarado o no almacenado |
| `ruleVersion` | **`1`**, `2` | Versión de la regla de normalización de ciudades |

Con `joinMode` distinto de `validated`, una clave repetida en el catálogo multiplica la fila (`Rec.fanout`): cada
fila de catálogo adicional produce una fila de destino más.

El panel del docente ofrece estas opciones en modo Laboratorio. El fallo simulado se elige entre seis
combinaciones fijas: sin fallo; extracción con reintento; transformación con reintento; carga parcial sin
transacción con reintento; carga con transacción y reintento; carga parcial sin reintento.
