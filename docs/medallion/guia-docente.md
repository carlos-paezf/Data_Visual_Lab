# Guía docente · Arquitectura Medallion

Guía para usar el simulador «Arquitectura Medallion» de Data Visual Lab. La sección «Guía por capítulo» se generó a partir de los módulos de contenido
(`src/simulations/medallion/content/chapters/*.ts`: objetivo, pregunta guía, variantes, notas, conclusión y limitaciones). **No hay una prueba que la mantenga al día** con el código: si cambia un capítulo, vuelva a generarla.
Las notas no necesitan cifras propias: las cifras salen del simulador. El [banco de preguntas](preguntas.md) (63 preguntas) acompaña esta guía. Las guías de los demás simuladores están enlazadas desde la [guía general](../guia-docente.md).

Fuente de verdad: el código y las pruebas (ver [pruebas.md](pruebas.md)); la especificación original está en [especificacion.md](especificacion.md).

## Antes de la clase

1. `npm run dev` y abrir http://localhost:5173 (o servir `dist/` tras `npm run build`). En la biblioteca, abra «Arquitectura Medallion».
2. Pantalla completa con `F`. Por debajo de 1900×1000 la maquetación es compacta: el diagrama ocupa el escenario y el código, las métricas y el panel del docente se abren de uno en uno, bajo demanda, como superposiciones (se cierran con `Esc`);
   a partir de 1920×1080 se muestran acoplados. El objetivo del capítulo ocupa como máximo dos líneas en la cabecera (el texto completo está en su atributo `title`) y se oculta en la maquetación compacta.
3. Elija el modo de uso (abajo). El botón **Glosario** de la cabecera explica cada término en español con su nombre técnico en inglés (62 términos propios de Medallion).
4. Prepare el caso: ocho ventas ficticias en tres lotes; tres registros se rechazan, uno es duplicado y cuatro avanzan; Gold publica `ventas_por_ciudad@1` con Bogotá 175.000 (R01 y R04), Medellín 50.000, Cali 55.000 y un total de 280.000
   (resumen derivado, no una cuarta ciudad) y promedio 70.000 (ver [dominio.md](dominio.md)).

## Modos de uso

El modo se elige en la barra inferior. Cambiar de modo **conserva** el capítulo, la posición y los resultados.

| Modo | Para qué | Qué permite | Qué oculta o bloquea |
|---|---|---|---|
| **Presentación** | Proyectar | Reproducción, pasos, variantes; métricas esenciales | Panel lateral cerrado por defecto (`P`); sin panel del docente |
| **Exploración** (por defecto) | Explicar y preguntar | Todo lo anterior y el panel del docente (`D`) con Preguntas, Notas y Laboratorio | Edición de la política de la variante |
| **Laboratorio** | Experimentar | Cambiar la variante de política en la pestaña Laboratorio del panel del docente | — |
| **Evaluación** | Evaluación formativa | Reproducción, diagrama, código opcional, métricas y preguntas sin respuesta | Respuestas y explicaciones, pestaña Explicación, objetivo, guía, cierre del capítulo, motivos de las métricas (enmascarados) y nombres de variante (neutros) |

Notas: el **capítulo 16** (Laboratorio experimental) tiene su propio formulario de experimento, que **no depende del modo**; el formulario se congela al registrar la hipótesis. Sus resultados son visibles aunque la evaluación esté bloqueada: las predicciones no se evalúan con el candado (decisión R4-12).
Las instrucciones «cambie… la política» de las notas requieren el modo Laboratorio.

## El candado de Evaluación

En Evaluación, cada pregunta (`QuestionContent`) declara dos listas de claves de elementos de la interfaz: `evidence` (lo que el estudiante necesita ver para responder) y `reveals` (lo que contiene la respuesta y se oculta mientras no se autoricen las respuestas).
El constructor `q()` añade siempre `chapter:conclusion` y `chapter:limitations` a `reveals`; si una clave es evidencia de otra pregunta del mismo capítulo, la evidencia gana. Hay 85 claves de elemento (`ELEMENT_KEYS`) y la lista de cada pregunta está en el [banco de preguntas](preguntas.md).
Bajo el candado además: se quita la pestaña Explicación, se enmascaran los motivos de las métricas, las variantes se muestran con rótulos neutros (no distinguen aprobado de bloqueado o fallido) y la vista `inc-flow` no adelanta el resultado.

- **Código del docente (opcional)**: al activar la evaluación se puede fijar un código que se pide para desbloquear las respuestas.
- La marca vive en `sessionStorage` con la clave `dvl:medallion:eval`: recargar la página dentro de la misma pestaña conserva el candado; otra pestaña no.
- **Es un control pedagógico, no de seguridad**: no impide que alguien con conocimientos de navegador lo salte. No lo use para exámenes con consecuencias sin supervisión.
- Cómo recuperar las respuestas: al salir de Evaluación (o al desbloquear) el diálogo pide el código del docente si se fijó uno, o una confirmación si no; al salir vuelven a estar disponibles las respuestas, las explicaciones y la lectura del resultado.

## Durante la clase

Atajos: `Espacio` reproduce o pausa; `←` y `→` avanzan operación por operación (cada paso resalta la línea de código y actualiza la explicación); `R` reinicia el capítulo; `F` pantalla completa;
`C` oculta o muestra el código; `M` muestra o recoge las métricas; `D` abre el panel del docente; `P` alterna Presentación y Exploración; `Esc` cierra una superposición.
Un clic sobre un registro abre su **inspector**; con teclado, `Tab` hasta una ficha del diagrama, flechas para recorrerlas e `Intro` para abrirla.

Las 22 vistas por capítulo (diagrama, esquema, linaje, gobernanza, observabilidad, contrato, gate, cuarentena, comparador de versiones, Backfill, explorador de producto y laboratorio, entre otras) se
asignan por capítulo: cada capítulo declara cuál abre primero (`stage`) y cuáles ofrece (`stages`).

## Cómo usar las preguntas

1. Pida una **predicción** antes de reproducir («¿cuántos registros llegarán a Gold?»).
2. Reproduzca y detenga en el primer registro retenido: ¿en qué capa y por qué regla?
3. Compare con la **variante** (política estricta, reproceso, retención) y pida qué cambió y por qué.
4. Cierre con la conclusión del capítulo y su limitación, que es parte de la lección: el simulador declara lo que no modela.

En Evaluación, deje las respuestas ocultas hasta que el grupo haya respondido; después salga del modo y discuta con la explicación de cada pregunta.

## Ruta de dos horas

Para una sola sesión (ver la secuencia completa de cinco sesiones en [cobertura-academica.md](cobertura-academica.md)):

| Minutos | Capítulos | Modo | Objetivo |
|---|---|---|---|
| 0–10 | 1 | Presentación | Predecir cuántos de los ocho registros llegan a Gold |
| 10–30 | 4, 6 | Exploración | Qué decide Silver y qué promete cada contrato |
| 30–55 | 7, 8 | Exploración | Por qué R05, R06 y R07 no pasan; remediar con corrección y catálogo (400.000) |
| 55–80 | 11, 12 | Exploración y Laboratorio | Time Travel `@1`, `@2`, `@3`; restauración frente a rollback; reproceso |
| 80–95 | 13, 14 | Exploración | Rastrear 175.000 hasta R01 y R04; roles y atributos restringidos |
| 95–115 | Preguntas de 7, 8, 11 y 14 | Evaluación | Respuesta individual sin respuestas visibles |
| 115–120 | 16 | Exploración | Dejar una hipótesis para el laboratorio como tarea |

## Errores frecuentes de los estudiantes

- Creer que **Bronze se corrige** al remediar: Bronze es append-only; la remediación agrega evidencia (corrección, catálogo, concesión) y reprocesa. La fila original no cambia.
- Confundir **consulta histórica, restauración, rollback y reproceso** (capítulo 11): la consulta no cambia nada, la restauración crea una versión, el rollback mueve el puntero y el reproceso recalcula con evidencia nueva.
- Pensar que el **total 280.000 es una cuarta ciudad**: es un resumen derivado de las tres.
- Creer que una **métrica en «no disponible» vale cero**: significa que no hay resultado; un 0 sería «no hubo ventas».
- Creer que la **idempotencia es una sola protección**: la ingestión por `eventId`, la deduplicación de negocio y el contenido idéntico protegen en capas; quitar solo una no basta para duplicar (capítulo 9).
- Creer que **APPEND es siempre igual a recalcular**: es equivalente salvo el duplicado de negocio entre lotes, que el motor advierte.
- Creer que la **seudonimización es anonimización**: el token se puede reidentificar; Silver conserva `customerId`.
- Creer que una **excepción autorizada borra el fallo**: el registro avanza rotulado como excepción y el `fail` original se conserva.
- Creer que una **publicación incompleta se oculta**: se rotula, no se oculta.
- Creer que el **candado de Evaluación es seguro**: es pedagógico.

## Solución de problemas

- **No veo el panel del docente**: está en Exploración o Laboratorio (`D`); en Presentación y Evaluación no existe.
- **No puedo cambiar la política**: requiere el modo Laboratorio (excepto el capítulo 16, que tiene su formulario propio).
- **Quedó una evaluación bloqueada**: cierre la pestaña o borre la clave `dvl:medallion:eval` de `sessionStorage`.
- **El laboratorio tarda con muchos registros**: el motor y el oráculo recalculan todo en el navegador; vea [benchmarks.md](benchmarks.md).

## Guía por capítulo

### Capítulo 1 · Fundamentos

**Objetivo:** Describir la responsabilidad de cada capa de la Arquitectura Medallion (Medallion Architecture) y comprobar qué registros avanzan y cuáles no.

**Pregunta guía:** ¿Qué le pasa a cada uno de los ocho registros de ventas desde la fuente hasta el consumo?

**Vistas:** Diagrama (diagrama de capas)

**Variantes:**

- `base` · Política por registro (reject-affected)
- `strict` · Política estricta (block-all)

**Guion sugerido**

- Abra con el diagrama completo y pida predecir cuántos registros llegarán a Gold antes de reproducir.
- Pulse Espacio para reproducir y detenga en el primer registro bloqueado: ¿en qué capa y por qué regla?
- Compare con la variante estricta (block-all): una sola regla bloqueante detiene todo el conjunto.
- Principio general: Medallion no obliga a tres sistemas físicos; en la nube las capas suelen ser zonas o esquemas sobre un mismo almacenamiento. El simulador solo muestra las capas lógicas.

**Conclusión del capítulo:** Cada capa tiene una responsabilidad distinta: Bronze conserva el origen, Silver valida y estandariza, y Gold agrega o detalla para un consumo concreto. Con la política por registro llegan cuatro de los ocho registros (R01, R02, R04 y R08) y los demás quedan apartados con su motivo; con block-all no se publica nada y los indicadores quedan «no disponibles», nunca en cero.

**Limitaciones y decisiones del escenario**

- Principio general frente a este escenario: Medallion es un patrón de organización lógico. Bronze, Silver y Gold pueden ser esquemas, tablas o zonas de un mismo almacenamiento (por ejemplo, en la nube) y no sistemas físicos separados; el simulador representa solo las capas lógicas y no modela infraestructura, nube ni costos.
- Decisión del escenario: el duplicado R03 se aparta antes de validar y la regla referencial de cliente (la de R07) es la única bloqueante. Otro escenario podría decidir distinto.

**Preguntas:** `q1-1`, `q1-2`

### Capítulo 2 · Fuentes e ingestión

**Objetivo:** Distinguir ingerir de validar: identificar el evento de ingestión (Ingestion Event) de cada registro y comprobar que la ingestión no rechaza datos sucios.

**Pregunta guía:** ¿Qué hace la ingestión con un importe negativo o una fecha que no existe?

**Vistas:** Diagrama (diagrama de capas)

**Variantes:**

- `base` · Política por registro (reject-affected)

**Guion sugerido**

- Señale que R05 (importe «-5.000») y R06 (fecha «31/11/2026») se ingieren sin objeción.
- Contraste con el capítulo 4: la validación ocurre después, en Silver.
- Pregunte qué identifica a un evento y por qué esa clave sirve para la idempotencia (capítulo 9).

**Conclusión del capítulo:** Ingerir no es validar: la ingestión recibe y persiste lo que llega con su procedencia (fuente, lote y evento) y solo exige la estructura técnica del esquema. R05 (importe «-5.000») y R06 (fecha «31/11/2026») se ingieren sin objeción y se rechazan después, en Silver. El eventId identifica cada entrega y es la clave de idempotencia.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: una entrega rechazada en la frontera (rechazo técnico o campo obligatorio ausente) no conserva su contenido. El registro de recepciones guarda el evento, los identificadores de registro y el motivo, pero no el payload rechazado; la fuente debe reenviarlo. En producción suele existir una zona de rechazo o cola de errores que lo conserva para reprocesarlo.
- Principio general frente a este escenario: la ingestión no interpreta ni corrige el contenido; exige únicamente la estructura técnica (los campos del esquema). Que un campo venga vacío o con un valor absurdo se decide en Silver.

**Preguntas:** `q2-1`, `q2-2`

### Capítulo 3 · Bronze

**Objetivo:** Comprobar que la capa Bronze conserva el texto de origen y solo agrega: comparar el valor original de un registro con lo que se calculará después.

**Pregunta guía:** ¿Por qué Bronze guarda «100.000» como texto y no como número?

**Prerrequisito:** Zona Raw y estrategias de carga: simulador «ETL frente a ELT».

**Vistas:** Diagrama (diagrama de capas)

**Variantes:**

- `base` · Política por registro (reject-affected)

**Guion sugerido**

- Seleccione R06 y lea su fecha original: sigue siendo «31/11/2026» aunque Silver la rechace.
- Subraye que Bronze conserva el duplicado R03: el origen no se “limpia”.
- Relacione con el reprocesamiento y el Backfill (capítulo 12): Bronze es la base para recalcular.
- Principio general: «no interpreta ni corrige» no significa «no se toca nunca». La retención de gobernanza puede eliminar atributos restringidos de forma registrada (capítulo 14).

**Conclusión del capítulo:** Bronze conserva el texto de origen tal como llegó, con su procedencia, y no interpreta ni corrige: R06 sigue siendo «31/11/2026» y R03 sigue guardado aunque Silver los aparte. Esa conservación permite auditar y reprocesar con reglas o evidencia nuevas sin volver a pedir los datos.

**Limitaciones y decisiones del escenario**

- Principio general frente a este escenario: el procesamiento no modifica ni borra filas de Bronze y las correcciones son registros nuevos. Sí puede cambiar Bronze una decisión de gobernanza registrada: la retención elimina de forma controlada atributos restringidos (capítulo 14) y conserva la identidad y el hash de la fila. «Solo agregar» describe el procesamiento, no una inmutabilidad absoluta.
- Bronze exige estructura técnica (los campos del esquema) y no valida el contenido. Una entrega a la que le faltan campos obligatorios se rechaza en la ingestión y no llega a Bronze (capítulo 2).
- En una plataforma real, Bronze suele vivir en almacenamiento de objetos en la nube bajo tablas transaccionales. El simulador representa solo la capa lógica.

**Preguntas:** `q3-1`, `q3-2`

### Capítulo 4 · Silver

**Objetivo:** Explicar qué garantías introduce Silver: aplicar reglas, estandarizar, deduplicar y enviar a cuarentena (Quarantine), y reconciliar 8 originales = 4 aceptados + 3 rechazados + 1 duplicado.

**Pregunta guía:** ¿Qué registros pasan a Silver, cuáles se rechazan y por qué regla?

**Prerrequisito:** Reglas, cuarentena y deduplicación: simulador «Calidad e integridad de datos».

**Vistas:** Diagrama (diagrama de capas)

**Variantes:**

- `base` · Política por registro (reject-affected)

**Guion sugerido**

- Reproduzca paso a paso y pida anticipar el resultado de cada validación.
- R03 es un duplicado excedente de R02 (T002): repite una clave ya aceptada y se aparta antes de validar, por eso no cuenta dos veces. No se evalúa con las reglas de validez, así que no se dice que sea «válido».
- Cierre con la conservación: 8 = 4 + 3 + 1. La deduplicación se aplica antes de validar (decisión del escenario).

**Conclusión del capítulo:** Silver ofrece valores tipados y estandarizados, una fila por clave de negocio, referencias válidas al catálogo y cada exclusión explicada en la cuarentena con su regla y su versión. La entrada se conserva: 8 originales = 4 aceptados + 3 rechazados + 1 duplicado excedente.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: la deduplicación por clave de negocio se aplica antes de validar. R03 se aparta como duplicado excedente de R02 sin evaluarse con las reglas de validez, de modo que no puede llamarse «válido»: solo repite una clave ya aceptada. Otro diseño podría validar primero y deduplicar después.
- Decisión del escenario: gana la fuente ecommerce sobre stores y, a igualdad, el menor identificador de registro. Es una precedencia declarada, no un principio general.
- Decisión del escenario: el importe negativo se trata como incumplimiento porque las devoluciones quedan fuera del caso.

**Preguntas:** `q4-1`, `q4-2`, `q4-3`

### Capítulo 5 · Gold

**Objetivo:** Rastrear un indicador de Gold hasta sus registros originales y reconciliar el total (280.000) con la suma de los importes aceptados.

**Pregunta guía:** ¿De qué registros sale el total de Gold y cuándo queda disponible para el consumo?

**Prerrequisito:** Linaje y vigencia de datos: simulador «Integración frente a federación».

**Vistas:** Diagrama (diagrama de capas)

**Variantes:**

- `base` · Política por registro (reject-affected)
- `strict` · Política estricta (block-all)

**Guion sugerido**

- Seleccione un registro aceptado y siga su linaje: Bronze → Silver → Gold.
- Compare 280.000 con la suma de todos los importes recibidos (445.000): la diferencia son los registros bloqueados.
- Con la variante estricta, Gold no se calcula y los indicadores quedan «no disponibles», nunca en cero.

**Conclusión del capítulo:** Gold se define por su consumo con contrato y no por su nivel de agregación: ventas_por_ciudad agrega y ventas_detalle detalla, ambos solo con filas aceptadas. El total de 280.000 se reconcilia con los importes (445.000 recibidos menos 165.000 que no avanzaron) y se rastrea hasta Bronze. Si el gate bloquea, los indicadores quedan «no disponibles», nunca en cero.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: solo hay dos productos de Gold. ventas_detalle se restringe a un consumidor autorizado y expone únicamente el token seudonimizado del cliente.
- Cada ejecución calcula un candidato y lo publica por reemplazo atómico de la versión vigente; no se modelan particiones, vistas materializadas ni actualización incremental de los agregados.

**Preguntas:** `q5-1`, `q5-2`, `q5-3`, `q5-4`

### Capítulo 6 · Contratos de datos

**Objetivo:** Leer y comparar los contratos de datos (Data Contract) de los cuatro tramos, distinguir el tipo y la severidad de sus condiciones y localizar la regla o condición que incumple un conjunto.

**Pregunta guía:** ¿Qué le exige cada tramo a los datos y qué condición del contrato incumple este conjunto?

**Vistas:** Contratos (abre en «Contratos»)

**Variantes:**

- `base` · Contratos 1.0 (rules-v1)
- `v2` · Contratos 2.0 (rules-v2)

**Guion sugerido**

- Principio general: un contrato es un dato versionado entre un productor y un consumidor; distingue el contrato técnico (esquema, tipos, claves), la regla de negocio, la expectativa de calidad, el SLA y la condición de aceptación, y cada condición lleva una severidad que decide qué ocurre cuando se incumple.
- Decisión del escenario: el importe negativo se trata como incumplimiento (las devoluciones quedan fuera del caso) y el cliente inexistente en el catálogo es la única regla bloqueante de Bronze → Silver. Otro escenario podría decidir lo contrario.
- Decisión del escenario: los contratos 2.0 entran en vigor el 2026-12-05 y añaden la regla de negocio de importe mínimo 50.000 (rules-v2) y el cambio de esquema de Silver (token obligatorio y columna canal, también en Silver → Gold); no cambian los umbrales de Silver → Gold ni de Gold → consumo.
- Limitación: el motor no tipifica las reglas por registro (solo las condiciones de conjunto llevan tipo) y no hay una regla de negocio entre las condiciones de conjunto de este escenario. Los contratos son datos validados: el simulador no ejecuta código de usuario.
- Limitación: el YAML y el SQL son listados ilustrativos generados desde el contrato inspeccionado; la aplicación solo simula estos conceptos y no ejecuta ninguno.

**Conclusión del capítulo:** Un contrato de datos es un dato versionado entre un productor y un consumidor: el tipo de cada condición dice qué se promete y su severidad dice qué ocurre al incumplirla. Entre las versiones 1.0 y 2.0 del tramo Bronze → Silver cambian la regla de importe mínimo y el esquema, el mismo conjunto recibe otro veredicto sin tocar Bronze y el total de Gold sigue en 280.000.

**Limitaciones y decisiones del escenario**

- Declarado pero no ejecutado: el contrato muestra la vigencia (desde y hasta), la frecuencia, el productor, el consumidor y el responsable, pero el motor no los hace cumplir (no valida fechas de vigencia ni la periodicidad). La compatibilidad solo interviene al evaluar un cambio de esquema (capítulo 10).
- Declarado pero no producido: el tipo de condición «regla de negocio» existe en el modelo y ninguna condición de conjunto de este escenario lo usa; la regla de importe mínimo de rules-v2 es una regla por registro, y las reglas por registro no llevan tipo.
- Decisión del escenario: los contratos 2.0 se aplican a toda la ejecución de la variante; no se modela la convivencia de versiones ni la migración de los consumidores.

**Preguntas:** `q6-1`, `q6-2`, `q6-3`, `q6-4`

### Capítulo 7 · Quality Gates

**Objetivo:** Distinguir el resultado de cada validación de la decisión agregada de un Quality Gate según la política de promoción, y demostrar que una condición bloqueante sin evidencia no equivale a una cumplida.

**Pregunta guía:** ¿Qué decide el gate cuando algunas validaciones fallan, y qué pasa si falta la evidencia para validar?

**Vistas:** Quality Gates (abre en «Quality Gates»)

**Variantes:**

- `base` · Por registro (reject-affected)
- `strict` · Estricta (block-all)
- `review` · Con revisión (require-review)
- `warnings` · Con avisos permitidos (allow-warnings)
- `exception` · Con excepción autorizada (GR-001)
- `sin-evidencia` · Catálogo ausente

**Guion sugerido**

- Principio general: el resultado de una validación y la decisión del gate son cosas distintas. La decisión combina la severidad de lo que falla, su nivel (registro o conjunto) y la política de promoción.
- Principio general: sin evidencia suficiente, error técnico y pendiente nunca cuentan como cumplido. Una condición bloqueante sin evidencia bloquea (o pide revisión) aunque la política sea por registro.
- Decisión del escenario: la regla referencial de cliente es bloqueante a nivel de registro y las demás reglas por registro son errores; el catálogo disponible es una condición bloqueante de conjunto. Con block-all y require-review esa regla referencial detiene todo el conjunto.
- Decisión del escenario: la concesión GR-001 exceptúa solo la fecha estricta de R06 en Bronze → Silver. No se pueden exceptuar los problemas estructurales ni el importe negativo (las devoluciones quedan fuera del caso).
- Limitación: allow-warnings se parece a la política por registro en este escenario porque ningún registro tiene solo avisos (el duplicado se aparta antes de validar); en datos con avisos la diferencia sería visible.
- Limitación: el contrafactual de «sin evidencia como cumplida» se calcula en memoria con la función de decisión del motor; no es una ejecución real. El SQL es un listado ilustrativo y la aplicación solo simula estos conceptos.

**Conclusión del capítulo:** El resultado de cada validación y la decisión del gate son cosas distintas: la decisión combina la severidad, el nivel (registro o conjunto) y la política de promoción. La ausencia de evidencia nunca equivale a cumplimiento, y una excepción autorizada deja avanzar al registro conservando su incumplimiento. Calculado, candidato y publicado son tres estados distintos de un producto.

**Limitaciones y decisiones del escenario**

- Declarado pero no producido: el modelo define los resultados «error técnico» y «pendiente», pero el motor no los genera en ninguna validación. Un error técnico detiene la ejecución y se registra como fallo de la ejecución, no como resultado de una regla. Tampoco se usa el tipo de condición «regla de negocio». Se mantienen en el vocabulario para que ninguno cuente como cumplido.
- Decisión del escenario: ningún registro tiene solo avisos, porque el duplicado se aparta antes de validar. Por eso allow-warnings coincide aquí con la política por registro; con datos que tuvieran solo avisos la diferencia sería visible.
- El contrafactual de «sin evidencia como cumplida» se calcula en memoria con la función de decisión del motor; no es una ejecución real.

**Preguntas:** `q7-1`, `q7-2`, `q7-3`, `q7-4`

### Capítulo 8 · Cuarentena y remediación

**Objetivo:** Inspeccionar los registros en cuarentena (qué incumplen, por qué y quién responde), distinguir un rechazo de un duplicado excedente y comparar las remediaciones posibles sin modificar Bronze.

**Pregunta guía:** ¿Qué se hace con un registro que no pasó el gate, y cómo se corrige sin tocar el dato original?

**Prerrequisito:** Cuarentena y deduplicación: simulador «Calidad e integridad de datos».

**Vistas:** Cuarentena (abre en «Cuarentena»)

**Variantes:**

- `base` · Cuarentena de la carga inicial (v1)
- `correccion` · Con la corrección COR-001
- `catalogo` · Con el catálogo actualizado
- `v2` · Corrección y catálogo (v2)
- `excepcion` · Con excepción autorizada (GR-001)

**Guion sugerido**

- Principio general: la cuarentena no es una papelera. Es una zona con dueño, motivo, estado e historial; un registro sale de ella cuando se resuelve (corregido, revalidado, exceptuado o excluido), nunca desaparece.
- Principio general: Bronze es la evidencia y no se modifica. Una corrección es un registro nuevo y versionado que se vincula al original; el reproceso produce una nueva versión de Silver y de Gold y deja las anteriores como superadas.
- Decisión del escenario: R05 (importe negativo) no es corregible ni exceptuable aquí; sin devolución modelada solo queda solicitar la corrección a la fuente o excluirlo de la publicación. R06 se corrige con COR-001 o se exceptúa con GR-001. R07 se resuelve con el catálogo actualizado.
- Decisión del escenario: el duplicado excedente (R03) no se corrige: ya existe el registro ganador. Se conserva en la cuarentena como evidencia de que se apartó, pero su resolución no cambia ninguna cifra.
- Limitación: «solicitar a la fuente» y «excluir de la publicación» son registros de flujo de trabajo de la vista; no ejecutan nada ni cambian las cifras del motor. Las remediaciones con efecto (corrección, catálogo, excepción) son las variantes del capítulo.
- Limitación: la corrección y la excepción dan la misma cifra en este escenario, pero no el mismo significado: la corrección arregla el dato; la excepción deja el incumplimiento visible y el producto lo declara. Este capítulo conecta con el resultado v2 sin repetir el capítulo de reprocesos.

**Conclusión del capítulo:** La cuarentena es una zona con dueño, motivo, estado e historial y no una papelera: un rechazo (el dato incumple una regla) no es lo mismo que un duplicado excedente (repite una clave ya aceptada). Las remediaciones agregan evidencia versionada y reprocesan sin modificar Bronze: la corrección y la excepción dejan Gold en 320.000 pero con distinta garantía, y la corrección más el catálogo llegan a 400.000.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: la cuarentena no tiene una política propia, se deriva de la política de promoción. Entra el registro que incumple una regla y el duplicado excedente; el registro válido que el gate retiene (por ejemplo, con block-all) queda «retenido» y no en cuarentena.
- Decisión del escenario: el duplicado excedente R03 se aparta antes de validar y no se evalúa con las reglas de validez, de modo que no puede llamarse «válido»: solo repite la clave del registro ganador.
- «Solicitar a la fuente» y «excluir de la publicación» son registros de flujo de trabajo de la vista: no ejecutan nada ni cambian las cifras. No hay un flujo de aprobación completo.

**Preguntas:** `q8-1`, `q8-2`, `q8-3`, `q8-4`

### Capítulo 9 · Ingestión incremental e idempotencia

**Objetivo:** Demostrar que reentregar un evento no altera Silver ni Gold (idempotencia): comprobar que el total se mantiene en 420.000, qué protección actúa en cada configuración y por qué sin protecciones el total llega a 440.000.

**Pregunta guía:** Si la fuente reenvía un evento ya procesado, ¿qué impide que se cuente dos veces y cómo se sabe qué protección actuó?

**Prerrequisito:** Estrategias de carga (APPEND y MERGE) e idempotencia: simulador «ETL frente a ELT».

**Vistas:** Recorrido del evento · Protecciones · Identidades · Código (abre en «Recorrido del evento»)

**Variantes:**

- `base` · Evento nuevo EV-0009 (ingestión incremental)
- `retry` · Reentrega de EV-0009 · ingestión idempotente y escritura MERGE
- `append` · Reentrega · ingestión idempotente y escritura APPEND
- `no-key` · Reentrega · ingestión sin clave y escritura MERGE
- `none` · Reentrega · ingestión sin clave y escritura APPEND

**Guion sugerido**

- Empiece por la variante base: una sola recepción y T008 entra una vez (420.000). Luego abra «retry» y avance hasta la primera operación.
- En la vista Protecciones compare las cuatro configuraciones antes de abrir ninguna: pida una hipótesis sobre el total de cada una.
- Distinga advertencia de fallo: abra la configuración sin protecciones y lea el incidente con su severidad; la ejecución termina publicada.
- En Identidades separe duplicado de entrega (mismo eventId) de duplicado de negocio (misma txn, otra fuente) y el identificador técnico de la clave de negocio.
- Limitación: es un escenario sintético de un solo evento reentregado; en producción la clave de idempotencia debe elegirse y conservarse con cuidado (ventana de retención, orden de llegada).

**Conclusión del capítulo:** Reentregar un evento ya procesado no altera Silver ni Gold: el total se mantiene en 420.000 gracias a la clave de idempotencia (eventId) en la ingestión o a la escritura MERGE por clave de negocio en Silver, y basta una de las dos. Solo sin ninguna de las dos el total sube a 440.000, y el motor lo señala con una advertencia, no con un fallo.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: hay un solo evento reentregado. En producción la clave de idempotencia debe elegirse y conservarse con cuidado (ventana de retención, orden de llegada, eventos fuera de orden), y aquí no se modelan.
- Decisión del escenario: el registro de recepciones, y no Bronze, conserva todas las recepciones, también las repetidas. Bronze solo guarda las filas de las entregas persistidas.
- La variante sin ninguna protección es pedagógica y no una recomendación.

**Preguntas:** `q9-1`, `q9-2`, `q9-3`, `q9-4`

### Capítulo 10 · Evolución de esquemas

**Objetivo:** Evaluar un cambio de esquema (Schema Evolution) contra la versión anterior del contrato y los consumidores, y decidir si es compatible, exige una migración o es bloqueante.

**Pregunta guía:** ¿Contra qué versión del contrato se evalúa el cambio y a quién rompe?

**Vistas:** Esquemas · Diagrama (abre en «Esquemas»)

**Variantes:**

- `opcional` · Añadir la columna opcional canal
- `obligatoria` · Añadir canal como columna obligatoria, sin valor por defecto
- `renombre-sin-alias` · Renombrar cliente a client_id (un consumidor la lee sin alias)

**Guion sugerido**

- Empiece por «Añadir la columna opcional canal» y active el consumidor estricto: la misma propuesta cambia de decisión. Añadir una columna no es compatible por definición, depende del contrato y de quién la lee.
- La evaluación siempre es contra la versión anterior al cambio: la interfaz muestra la versión evaluada. C-INGESTA-BRONZE v1.0 conserva canal como opcional porque lo necesita el incidente I14; para evaluar su alta se parte del esquema sin canal.
- El renombramiento de cliente tiene dos variantes: con alias (migración) y con un consumidor que la usa sin alias (bloqueante). El tercer caso (incompatible) combina varios cambios.
- CSV no admite anidamiento: el mismo campo anidado cambia de decisión al cambiar el formato de la fuente.
- La migración SQL es una ilustración del dialecto SQL genérico (cercano a Spark SQL / Delta Lake); la aplicación solo simula estos conceptos y no ejecuta SQL.

**Conclusión del capítulo:** Un cambio de esquema se evalúa contra la versión anterior del contrato, su modo de compatibilidad, el formato de la fuente y los consumidores que lo leen: la misma propuesta puede ser compatible, exigir una migración o ser bloqueante. Añadir una columna opcional no es compatible por definición.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: la base contra la que se evalúa no incluye la columna canal, aunque C-INGESTA-BRONZE v1.0 la conserva como opcional por el incidente I14. Es una decisión de la dirección técnica para poder evaluar su alta.
- Solo el alta de canal y el renombramiento de cliente tienen una ejecución propia en el motor; los demás casos parten de la base v1 y se evalúan con la función de compatibilidad, sin ejecutar la migración. El código de migración es ilustrativo.
- Decisión del escenario: una entrega con el contrato incompatible (I09) se rechaza en la ingestión y su contenido no se conserva (capítulo 2). La recuperación exige un alias o una migración y la reentrega.

**Preguntas:** `q10-1`, `q10-2`, `q10-3`, `q10-4`, `q10-5`

### Capítulo 11 · Versionado y Time Travel

**Objetivo:** Comparar versiones del producto (entradas, registros, indicadores y linaje), consultar @1 (280.000), @2 (400.000) y @3 (420.000) sin alterar nada y distinguir consulta histórica, retroceso pedagógico, restauración, reprocesamiento y rollback.

**Pregunta guía:** ¿Qué versión estoy viendo, de qué entradas sale y qué operación puedo aplicar sobre ella sin dañar lo ya publicado?

**Vistas:** Comparador · Consultar y restaurar · Tiempos y versiones · Código (abre en «Comparador»)

**Variantes:**

- `base` · Tres versiones publicadas (@1, @2 y @3)
- `retention-2` · Retención de las dos últimas versiones
- `retention-1` · Retención de la última versión
- `failed` · Candidato fallido entre dos versiones publicadas

**Guion sugerido**

- Empiece por el comparador con @2 y @3: dependencias iguales salvo Bronze y Silver, un registro añadido (R09) y el total de 400.000 a 420.000.
- En «Consultar y restaurar» muestre que la consulta histórica y el retroceso de la animación no modifican el lago, y que restauración y rollback sí lo hacen, de forma distinta.
- Abra la retención de la última versión: el contenido de @1 desaparece pero su manifiesto permanece; los indicadores quedan «no disponibles», nunca en cero.
- Con el candidato fallido, pida que prediga el número de la versión publicada tras el reintento antes de abrir el comparador.
- Limitación: las versiones @n son manifiestos propios del simulador; en Delta Lake o Iceberg el número de versión lo asigna el motor y la sintaxis de Time Travel difiere.
- Límite de los motores reales: Time Travel solo alcanza las versiones que la retención y la limpieza de archivos no hayan eliminado, y no sustituye a una copia de respaldo. Los tiempos del simulador son instantes simulados.

**Conclusión del capítulo:** Una versión publicada es inmutable: consultar @1 (280.000), @2 (400.000) o @3 (420.000) es una lectura que no cambia nada, mientras que la restauración crea una versión nueva y el rollback mueve el puntero de publicación. La retención decide qué contenido se conserva y no qué versiones existen: una versión purgada conserva su manifiesto y sus indicadores quedan «no disponibles», nunca en cero.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: las versiones @n son manifiestos propios del simulador, y un candidato fallido o bloqueado consume su número, de modo que las versiones no se renumeran. En motores reales el número o la instantánea lo asigna el motor y la sintaxis de Time Travel cambia.
- Límite de los motores reales: la ventana consultable está acotada por la retención y por la limpieza de archivos antiguos; pasada esa ventana una versión ya no se puede consultar aunque su metadato exista. Time Travel no sustituye a una copia de respaldo.
- Los tiempos de ingestión, procesamiento y publicación son instantes simulados (minutos desde el inicio del escenario) y no relojes reales; el simulador publica en el mismo instante en que procesa. El tiempo del dato es el de la venta, y la fecha de R06 en @2 procede de una corrección, no del origen.
- La retención y las operaciones de consulta, restauración y rollback se calculan sobre una copia del lago: no modifican el lago que se muestra.

**Preguntas:** `q11-1`, `q11-2`, `q11-3`, `q11-4`, `q11-5`

### Capítulo 12 · Reprocesamiento y Backfill

**Objetivo:** Reconstruir un producto desde Bronze con nueva evidencia (v1 → v2: 280.000 a 400.000), justificar qué cambió, con qué evidencia y versión de origen, y distinguir un Backfill acotado de una publicación completa gracias a la publicación atómica.

**Pregunta guía:** ¿Qué cambió en el producto, por qué, con qué evidencia y qué versión ven los consumidores mientras tanto?

**Vistas:** Qué cambió · Backfill · Publicación atómica · Productos de datos · Código (abre en «Qué cambió»)

**Variantes:**

- `base` · Reprocesamiento v1 → v2 (COR-001 y cat-v2)
- `batch` · Backfill del lote B-2026-12-02 con rules-v2 · replace-partition
- `merge` · Backfill del mismo lote con rules-v2 · merge
- `dates` · Backfill por fechas de venta (2026-12-03) con rules-v2
- `publish-failure` · Fallo de publicación del candidato v2
- `publish-recovery` · Recuperación tras el fallo (reintento desde el checkpoint)

**Guion sugerido**

- Empiece por «Qué cambió» en la variante base: pida que prediga qué registros pasan a Silver antes de mostrar la tabla y la evidencia (COR-001 y cat-v2).
- Compare «replace-partition» y «merge» sobre el mismo lote: el resultado depende de la política de escritura, no solo de las reglas.
- En «Publicación atómica» siga el fallo y la recuperación operación por operación; subraye qué versión ven los consumidores en cada momento.
- En «Productos de datos» muestre que ventas_detalle es Gold sin ser agregado, y qué columnas y consumidores lo distinguen de ventas_por_ciudad.
- Limitación: el Backfill del simulador reprocesa un solo intervalo y combina con Silver vigente; en producción también hay que coordinar particiones, costos y orden de reprocesamiento.

**Conclusión del capítulo:** Reprocesar reconstruye Silver y Gold desde Bronze con evidencia o reglas nuevas sin tocar lo publicado: v1 → v2 pasa de 280.000 a 400.000 por la corrección COR-001 y el catálogo cat-v2, y la @1 sigue consultable. Un Backfill reprocesa solo un intervalo y se publica de forma atómica: una ejecución parcial o fallida nunca reemplaza en silencio a una publicación completa, y la política de escritura (replace-partition frente a merge) puede cambiar el resultado.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: el Backfill reprocesa un único intervalo (lotes o fechas de venta) y lo combina con el Silver vigente; en producción también hay que coordinar particiones, costos y el orden de reprocesamiento.
- Decisión del escenario: la política de escritura por defecto es replace-partition y un Backfill cuyo resultado no cambia lo publicado no crea una versión de Gold.
- Los listados SQL y PySpark del Backfill son ilustrativos: usan una vista validada con las reglas indicadas, pero la aplicación no los ejecuta.

**Preguntas:** `q12-1`, `q12-2`, `q12-3`, `q12-4`, `q12-5`

### Capítulo 13 · Linaje entre capas

**Objetivo:** Rastrear un indicador de Gold hasta los registros de Bronze que lo producen, las reglas y las versiones que intervinieron, y distinguir el linaje confirmado del inferido y del declarado.

**Pregunta guía:** ¿De qué registros sale la cifra de Bogotá y qué cambia si uno de ellos se corrige?

**Prerrequisito:** Linaje de datos: simulador «Integración frente a federación».

**Vistas:** Linaje · Diagrama (abre en «Linaje»)

**Variantes:**

- `base` · v1 · escenario base (ocho ventas)
- `reproceso` · v2 · reproceso con la corrección COR-001 y cat-v2
- `purgado` · v2 con Silver@1 y Gold@1 purgados por retención

**Guion sugerido**

- Seleccione «Fila Gold» y Bogotá: los contribuyentes son R01 y R04 (T001, T003) y suman 175.000; compárelo con la reconciliación.
- Cambie a «Impacto» desde un registro Bronze: así se contesta «¿qué se ve afectado si lo corrijo?» (análisis de impacto).
- Linaje de tabla y de columna son declarados (catálogo y contratos del escenario): el motor no los mide. Linaje de registro, ejecución y versión sí salen del motor.
- En la variante con versiones purgadas, el vínculo Bronze → Gold@1 se reconstruye del manifiesto: está inferido, no confirmado. Active «solo vínculos confirmados» para comprobar qué desaparece.
- Las cardinalidades 1:1, 1:N, N:1 y N:M se calculan sobre las aristas mostradas; una regla se aplica a muchas filas y cada fila tiene muchas reglas.

**Conclusión del capítulo:** El linaje responde dos preguntas opuestas: de dónde viene una cifra (contribuyentes, hacia atrás) y qué se ve afectado si cambia (impacto, hacia adelante). Bogotá (175.000) sale de R01 y R04. Cada vínculo es confirmado (evidencia registrada), inferido (reconstruido de un manifiesto) o declarado (catálogo), y solo el primero es evidencia.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: el linaje de tabla y de columna es declarado (catálogo y contratos del escenario) y el motor no lo mide. El de registro, ejecución y versión sale de las ejecuciones simuladas.
- El grafo se deriva de las operaciones del motor; no se modela la captura automática del linaje desde herramientas externas ni su intercambio con otros sistemas.

**Preguntas:** `q13-1`, `q13-2`, `q13-3`, `q13-4`

### Capítulo 14 · Gobernanza y seguridad

**Objetivo:** Verificar qué rol puede leer qué capa y qué atributos, comprobar cómo Silver minimiza y Gold muestra solo lo necesario, y justificar por qué el acceso a Gold no concede acceso a Bronze.

**Pregunta guía:** ¿Quién puede leer el correo de un cliente y en qué capa?

**Prerrequisito:** Enmascaramiento y seudonimización: simulador «ETL frente a ELT».

**Vistas:** Gobernanza (abre en «Gobernanza»)

**Variantes:**

- `base` · v1 · políticas por capa del escenario
- `retencion` · v2 con la retención aplicada a Bronze, Silver y Gold
- `i18` · ventas_detalle configurado con la columna email (I18)

**Guion sugerido**

- Cambie de rol en la tabla de acceso: el Consumidor lee Gold y nada más; el Data Scientist lee Silver y Gold pero no el correo; el Auditor lee metadatos de todas las capas, no los atributos restringidos.
- La clasificación de cliente como interna es una decisión del escenario: es un código opaco ficticio (C01). Los atributos personales email y documento son restringidos. En otra organización, el Data Owner puede decidir lo contrario.
- La seudonimización es simulada (token determinista con una sal fija del escenario). No es anonimización: quien conozca la sal puede reidentificar.
- La retención no es inmutabilidad indefinida: tras N versiones Bronze elimina de forma controlada los atributos restringidos, conserva la identidad y el hash de la fila como evidencia y registra la acción. Las cifras de Silver y Gold no cambian.
- En la variante I18 la compuerta gold→consumo bloquea la publicación y la versión vigente permanece: ningún consumidor recibe el atributo.

**Conclusión del capítulo:** La política de acceso sigue al atributo y a la capa, no a la plataforma: quien lee Gold no lee Bronze, el correo es restringido allí donde exista una copia, Silver minimiza, Gold expone solo lo necesario y la compuerta gold→consumo bloquea un producto que exponga un atributo restringido. La retención es una decisión de gobernanza registrada.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: cliente (C01) es interno porque es un código opaco ficticio, mientras que email y documento son restringidos. No es un principio general: la clasificación la decide el Data Owner y cambia con el contexto.
- Limitación declarada: la seudonimización solo protege en el producto de detalle de Gold. Dentro de Silver cada fila conserva el código de cliente junto a su token, de modo que el seudónimo no impide reidentificar en esa capa y la protección depende del control de acceso a Silver.
- La seudonimización es simulada (token determinista con una sal fija del escenario) y no es anonimización: quien conozca la sal puede reidentificar. No se implementa seguridad real (cifrado, autenticación ni auditoría de accesos).

**Preguntas:** `q14-1`, `q14-2`, `q14-3`, `q14-4`, `q14-5`, `q14-6`

### Capítulo 15 · Observabilidad y resiliencia

**Objetivo:** Inyectar un incidente (I01–I18), diagnosticarlo con las métricas, los incidentes registrados y los checkpoints, y comprobar que la publicación atómica deja intacta la versión vigente y que el reintento reanuda desde un checkpoint.

**Pregunta guía:** ¿Qué ve el consumidor cuando una ejecución falla y cómo se recupera el pipeline?

**Vistas:** Observabilidad · Diagrama (abre en «Observabilidad»)

**Variantes:**

- `i12` · I12 · Fallo de publicación de Gold
- `i11` · I11 · Fallo de escritura de Silver
- `i13` · I13 · Checkpoint perdido o inconsistente
- `sin-idempotencia` · v3 sin protecciones de idempotencia (registro de advertencias)

**Guion sugerido**

- Empiece por I12: la versión vigente permanece y el reintento reanuda desde el checkpoint de Silver, sin recalcularlo. Compare con I10 e I11, que fallan antes (Silver) y reprocesan Silver desde el checkpoint de Bronze.
- I13 es el reintento con el checkpoint perdido: el motor lo descarta y reprocesa desde Bronze; la idempotencia da el mismo resultado.
- Las métricas de una ejecución fallida o bloqueada se muestran «no disponible», nunca 0: un 0 se leería como «sin ventas». Las estimaciones (antigüedad en minutos simulados) se rotulan como estimadas.
- Una advertencia (severity warning, por ejemplo duplicado de negocio entre lotes) no cambia el resultado ni la compuerta; un incidente sí. Compárelo con la variante sin idempotencia.
- La política elegida cambia la consecuencia: compare I02 con reject-affected (publicación incompleta rotulada) y con block-all (ejecución bloqueada).
- Los dieciocho incidentes se inyectan desde el catálogo de la vista; siete son además variantes del capítulo para recorrerlos operación por operación en el reproductor y el diagrama.
- Es una selección de incidentes del anexo D.3, no un simulador de operaciones: no hay planificadores, alertas ni paneles de infraestructura.

**Conclusión del capítulo:** Observar es poder responder qué pasó y qué quedó publicado: una ejecución fallida deja intacta la versión vigente, sus indicadores aparecen «no disponibles» (nunca en cero) y el reintento reanuda desde un punto de control válido o, si este es dudoso, reprocesa desde Bronze con el mismo resultado. Una advertencia deja evidencia sin cambiar el resultado, y un total plausible puede esconder un duplicado.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: ante un rechazo técnico en la ingestión (I09) el contenido rechazado no se conserva; solo queda la recepción con su motivo. Una zona de rechazo permitiría reprocesarlo sin pedir la reentrega a la fuente.
- Decisión del escenario: cada incidente se inyecta en un contexto fijo (I10, I11, I12 y de I15 a I18 sobre un reproceso v2; I13 sobre un reintento; el resto sobre la carga inicial). Otro contexto podría dar otra consecuencia.
- Es una selección de incidentes del anexo D.3, no un simulador de operaciones: no hay planificadores, alertas ni paneles de infraestructura, y las estimaciones (antigüedad en minutos simulados) no son medidas reales.

**Preguntas:** `q15-1`, `q15-2`, `q15-3`, `q15-4`, `q15-5`, `q15-6`

### Capítulo 16 · Laboratorio experimental

**Objetivo:** Diseñar un experimento con una semilla propia, predecir sus válidas, su total publicado y la decisión del gate, y compararlos con el motor y con una referencia independiente, distinguiendo lo solicitado, lo aceptado y lo efectivo.

**Pregunta guía:** ¿Qué habría que cambiar para que mi predicción fuera cierta, y por qué lo efectivo no siempre es lo que pedí?

**Vistas:** Laboratorio (abre en «Laboratorio»)

**Guion sugerido**

- Empiece con el preset «Escenario base v1» y compare su predicción de 280.000 con el motor; luego pruebe «block-all» y vea por qué no se publica nada.
- Pida que registren la hipótesis ANTES de ejecutar: una hipótesis acertada por casualidad enseña menos que una errada razonada.
- Cambie solo un parámetro cada vez. La semilla fija los datos: dos estrategias comparan exactamente las mismas entregas.
- Compare «solicitado», «aceptado» y «efectivo» en las proporciones: lo efectivo sale de los datos entregados, no del número escrito.
- Con volúmenes grandes la ejecución puede tardar de forma perceptible: el motor real recalcula todo en el navegador.
- Límites: la tasa de rechazo es una advertencia salvo que se marque como bloqueante; la política de cuarentena la determina la política de promoción; solo I02, I10, I11 e I12 están disponibles como incidentes.

**Conclusión del capítulo:** Lo solicitado, lo aceptado y lo efectivo son tres valores distintos: con 8 registros, 0,10 de inválidos es 1 registro, es decir 12,5 %. Una hipótesis registrada antes de ejecutar se compara con el motor y con una referencia independiente; si estos dos coinciden y difieren de la predicción, lo razonable es revisar la predicción.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: el laboratorio es un experimento activo. Solo ofrece los incidentes I02, I10, I11 e I12, y los resultados son visibles aunque la evaluación esté bloqueada: las predicciones no se evalúan con el candado.
- Decisión del escenario: la política de cuarentena no se configura por separado, la determina la política de promoción. La tasa de rechazo es una advertencia salvo que se marque como bloqueante.
- Decisión del escenario: el escenario base usa los ocho registros fijos de la especificación, porque un generador no puede reproducir esos importes con una semilla; los demás experimentos usan datos generados con la semilla elegida.

**Preguntas:** `q16-1`, `q16-2`, `q16-3`

