# Guía docente · Data Governance

Generada desde `src/simulations/data-governance/content/chapters/*.ts`, `content/teacherGuide.ts`, `content/stages.ts` y `src/shared/glossary/dg/`. No la edite a mano: regénerelo con `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts`. Las cifras de la conclusión salen del motor (variante inicial de cada capítulo, paso 0, como las calcula la aplicación). Las políticas, los usuarios y los datos son ficticios y sintéticos: el simulador no certifica nada ni afirma cumplimiento legal.

Capítulos: 16. Preguntas: 69. Términos de glosario propios: 34.

## Notas generales

- Todo lo que se ve sale de una ejecución del motor de políticas: la interfaz lee la ejecución congelada y no recalcula nada.
- Las políticas, los usuarios y los datos son sintéticos y ficticios. El simulador no certifica, no afirma cumplimiento legal y no ofrece seguridad real.
- La gobernanza define, aprueba, versiona y responde por la política; el motor (PDP) y el punto de aplicación (PEP) son gestión. Las fases de objetivo, condición y combinación son la decisión; las de obligaciones y entrega, la aplicación.
- Los estados de tres valores se muestran siempre con un símbolo y un texto, nunca solo con color.
- Evaluación: el candado oculta la decisión, las razones, las obligaciones y lo entregado de las solicitudes preguntadas; la solicitud, la política y los datos siguen visibles. Es un control de aula, no de seguridad.
- Los 16 capítulos siguen el orden de la especificación; el 16 es el laboratorio, donde la predicción del estudiante se contrasta con el motor y con un oráculo independiente.

## Atajos de teclado

| tecla | acción |
|---|---|
| Espacio | Reproducir o pausar |
| ← / → | Fase anterior / siguiente |
| R | Volver al inicio |
| F | Pantalla completa |
| C | Panel lateral |
| D / P | Docente / presentación |
| Esc | Cerrar pregunta y paneles |

## Guía por capítulo

### Capítulo 1 · Fundamentos de gobernanza

**Objetivo:** Separar la gobernanza (quién define, aprueba, versiona y responde por la política) de la gestión (el motor que decide aplicando esa política y el punto de aplicación que ejecuta lo exigido), siguiendo una solicitud de datos desde que llega hasta la evidencia que deja.

**Pregunta guía:** ¿Quién decidió lo que recibió el analista y quién hizo que lo recibiera así?

**Introducción:** La gobernanza no es una lista de reglas: es una cadena que se puede verificar. Una persona pide un dato con una finalidad; el motor de políticas busca qué políticas apuntan a esa solicitud, evalúa sus condiciones con tres valores (verdadera, falsa, indeterminada) y combina el resultado en una decisión. Ese motor (el punto de decisión) es gestión: aplica una política que la gobernanza definió, aprobó y versionó, y de la que responde. Después, el punto de aplicación ejecuta lo que la política exigió antes de entregar (otra tarea de gestión), y el registro de auditoría deja la evidencia. Todo lo que ve en pantalla sale de una ejecución del motor. Avance fase a fase, o retroceda al inicio, y compare las cuatro solicitudes. Las políticas del simulador son ficticias.

**Prerrequisito:** Idea general de las capas Bronze, Silver y Gold (Medallion), de la adecuación de un dato a su propósito (Data Quality) y de la procedencia de un dato (Data Lineage); aquí solo se citan.

**Vistas:** Motor de políticas

**Guion del motor:** casos `M01`, `M02`, `M03`, `M21`

**Variantes:**

- `m01` · M01 · Agregado permitido, con supresión (solicitud `M01`): Una solicitud que la política permite con una obligación: enseña que permitir no es entregar todo lo pedido y que alguien distinto de quien decidió ejecuta la obligación.
- `m02` · M02 · Misma persona, otra finalidad: denegada (solicitud `M02`): La misma persona y la misma consulta que M01, con otra finalidad: enseña que la finalidad es parte de la solicitud y que, sin política que la permita, el motor deniega.
- `m03` · M03 · Denegación expresa de una columna (solicitud `M03`): Una política de denegación que aplica por la finalidad de una columna: enseña que la denegación prevalece aunque la persona tenga permisos en otras solicitudes.
- `m21` · M21 · Atributo ausente: condición indeterminada (solicitud `M21`): La condición de la política no se puede evaluar porque falta un atributo: enseña los tres valores de la condición y que «no sé» nunca concede el acceso.

**Conceptos núcleo:** `data-governance`, `data-management` · **de apoyo:** `policy-decision-point`, `policy-enforcement-point`, `default-deny`, `deny-overrides`, `policy-obligation`

**Guion sugerido**

- Antes de abrir M01, pida predecir si el analista recibe el agregado completo.
- M01: recorra las seis fases y marque en voz alta el paso de la decisión del motor a la aplicación por el punto de aplicación; ambas son gestión de una política que la gobernanza definió.
- M02: la misma persona y la misma consulta con otra finalidad. Pregunte qué cambió en la solicitud antes de mirar la política.
- M21: una condición indeterminada no es una condición falsa; ambas dejan sin acceso, por razones distintas.
- Cierre: la gobernanza define y responde por la política, la gestión la aplica y la evidencia permite comprobarlo.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo en modo Exploración: la cadena aparece completa. Use «Volver al inicio» para recorrerla fase a fase.
- Tenga presente que las políticas del simulador son ficticias y los datos, sintéticos.

**Secuencia en el simulador**

- Pregunta inicial: «si un analista pide ventas por ciudad, ¿quién decide que las reciba y quién las prepara?». Deje que el grupo la responda antes de abrir la cadena.
- Recorra M01 fase a fase. Las primeras fases son la decisión (el motor aplica la política) y las dos siguientes la aplicación (el punto de aplicación ejecuta la obligación); la última deja la evidencia. La gobernanza no aparece en la ejecución: está en la política que se aplica.
- Cambie a M02: misma persona y misma consulta, otra finalidad. Pida predecir la decisión y luego compare.
- Cierre con M21 (condición indeterminada) y M03 (denegación expresa): en ambas la política protege aunque nadie ejecute nada.

**Para discutir**

- ¿Qué parte de la cadena pertenece a quien define la política y cuál a quien opera la plataforma?
- ¿Qué pasaría si el punto de aplicación no consultara al motor de políticas?

**Errores frecuentes**

- Creer que una política «filtra» los datos: solo decide y declara obligaciones.
- Creer que permitir es entregar todo lo pedido, o que un atributo ausente es lo mismo que un atributo falso.

**Cómo evaluar**

- El estudiante nombra qué decidió la política y qué ejecutó el punto de aplicación en una solicitud.
- Explica por qué la finalidad cambia la decisión y qué significa «indeterminada».

**Conclusión del capítulo:** M01: 1 política apuntó a la solicitud (P-ANA-AGG); el motor, aplicando la política vigente, decidió «Permitir con obligaciones» (razón principal: rule-permit(P-ANA-AGG)). El punto de aplicación ejecutó 1 obligación antes de entregar (Suprimir grupos con menos de 3 titulares) y entregó 2 filas. El registro AUD-000 deja la evidencia. La gobernanza define la política, la gestión la aplica (decisión y aplicación) y el registro permite comprobar las dos cosas.

**Limitaciones**

- La cadena de este capítulo es de una sola solicitud: las demás vistas (roles, catálogo, comparador, auditoría, indicadores) llegan en los capítulos siguientes.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q1-1`, `q1-2`, `q1-3`, `q1-4`

### Capítulo 2 · Roles y matriz RACI

**Objetivo:** Asignar a cada rol su papel (Responsable, Aprobador, Consultado, Informado) en las actividades sobre el dato y detectar cuándo una solicitud rompe la separación de funciones.

**Pregunta guía:** ¿Quién aprobó, quién custodia y quién usó el dato, y son personas distintas?

**Introducción:** La gobernanza empieza por saber quién responde de cada cosa. La matriz RACI dice, para cada actividad (pedir una autorización, aprobarla, aplicar los controles, usar el dato, verificar la evidencia), quién es Responsable, quién es Aprobador, quién es Consultado y quién es Informado. Una actividad válida tiene un solo Aprobador. Después se compara la matriz con lo que ocurrió en cuatro solicitudes de la ejecución: la vista marca en la matriz quién actuó y comprueba la separación de funciones (nadie aprueba lo que pidió; quien aprueba, custodia y usa son sujetos distintos). La decisión final es del motor de políticas, que el capítulo permite abrir en la vista «Motor de políticas». La matriz y las políticas del simulador son ficticias.

**Prerrequisito:** Los roles Owner (decide), Steward (da significado a los datos) y Custodian (opera la plataforma) de Data Quality, Medallion y Data Lineage; aquí se asignan a actividades concretas.

**Vistas:** Matriz RACI · Motor de políticas

**Guion del motor:** casos `M08`, `M09`, `M27`

**Variantes:**

- `g1` · G1 · El Owner aprueba el acceso temporal (solicitud `approve-G1`): El camino correcto: el Owner del activo aprueba lo que otra persona pidió. Enseña el patrón que las demás variantes rompen: quien pide, quien aprueba y quien custodia son sujetos distintos.
- `m08` · M08 · Autoaprobación (solicitud `M08`): Quien pide la autorización la aprueba él mismo: enseña la separación de funciones (SoD) rota y que el motor la prohíbe aunque nadie más intervenga.
- `m27` · M27 · Aprueba quien no es el Owner (solicitud `M27`): Aprueba otra persona, no el solicitante, pero no es el Owner del activo: enseña que separar funciones no basta, también hay que aprobar con el papel correcto.
- `m09` · M09 · Lectura con la autorización aprobada (solicitud `M09`): Quien usa el dato lo lee con la autorización que el Owner aprobó: enseña los tres papeles (aprueba, custodia, usa) ocupados por sujetos distintos y que el custodio opera sin ser quien decide.

**Conceptos núcleo:** `raci-matrix`, `segregation-of-duties` · **de apoyo:** `data-owner`, `data-steward`, `data-custodian`, `default-deny`

**Guion sugerido**

- Antes de abrir cada variante, pida que predigan si el motor aprobará y por qué.
- G1: el patrón correcto. Pida que señalen en la matriz la celda en la que actuó el Owner.
- M08 frente a M27: ambas se deniegan, por razones distintas. En M08 se rompe la separación de funciones; en M27 no, pero aprueba quien no es el Owner.
- M09: los tres papeles los ocupan sujetos distintos y el custodio no decide; aun así el dato llega enmascarado.
- Cierre: aprobar, custodiar y usar son tres funciones; si una persona reúne dos, la solicitud se detiene.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo con la vista «Matriz RACI»: las celdas marcadas son las del sujeto que actuó en la solicitud.
- Tenga a mano la vista «Motor de políticas» para contrastar la comprobación de la matriz con la decisión del motor.
- Recuerde que la matriz, las políticas y los datos son ficticios.

**Secuencia en el simulador**

- Pregunta inicial: «si una persona pide un acceso, ¿quién debería aprobarlo y por qué no ella misma?». Deje que el grupo la responda antes de abrir la matriz.
- Recorra la matriz con las flechas y lea cada papel. Compruebe que cada actividad tiene un solo Aprobador.
- Abra G1 (el camino correcto) y luego M08: pida identificar qué papel se repite en M08.
- Compare M08 con M27: ambas se deniegan; pida explicar qué falla en cada una.
- Cierre con M09: los tres papeles en sujetos distintos y el dato entregado con máscaras.

**Para discutir**

- ¿Qué riesgo corre la organización si quien pide también aprueba?
- ¿Por qué el Steward, que conoce los datos, no puede aprobar el acceso?
- ¿Qué más habría que revisar si dos personas distintas se ponen de acuerdo?

**Errores frecuentes**

- Creer que separar funciones es lo mismo que tener un aprobador: en M27 se separan y aun así se deniega.
- Confundir al Custodian (opera) con el Owner (decide).
- Creer que la matriz RACI ejecuta controles: solo asigna responsabilidades.

**Cómo evaluar**

- El estudiante lee la matriz y nombra el Aprobador de cada actividad.
- Distingue una violación de la separación de funciones de una aprobación por quien no es Owner.

**Conclusión del capítulo:** approve-G1: aprueba U-OWN, custodia U-CUS y usa U-ENG: quien aprueba, quien custodia y quien usa son sujetos distintos; quien aprueba es el Owner del activo. El motor decidió «Permitir» (razón principal: rule-permit(P-OWNER-APPROVE)) y el registro AUD-001 deja la evidencia. La matriz reparte la responsabilidad; la política y el motor la hacen cumplir.

**Limitaciones**

- La matriz RACI es un ejemplo ficticio: las organizaciones reales asignan los papeles según su estructura y sus procesos.
- La vista comprueba la separación de funciones con los datos de la solicitud (quién pide, aprueba, custodia y usa); no detecta colusión entre personas distintas.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q2-1`, `q2-2`, `q2-3`, `q2-4`

### Capítulo 3 · Catálogo y metadatos

**Objetivo:** Leer la ficha de un activo (metadatos técnicos, de negocio y operativos) y reconocer qué revelan las estadísticas que el catálogo publica.

**Pregunta guía:** ¿Qué dice el catálogo del activo y qué información deja ver sin leer ninguna fila?

**Introducción:** El catálogo es el inventario de los datos: para cada activo guarda metadatos técnicos (capa, columnas, tipos, de dónde se deriva), de negocio (Owner, Steward, Custodian, qué columnas son personales o cuasi-identificadoras) y operativos (calidad, retención, cuántas columnas muestran estadísticas). Parece inofensivo porque no entrega filas, pero las estadísticas (valores distintos, rango, ejemplos) también informan: un mínimo pequeño en una columna de conteos delata un grupo reducido. La vista muestra la ficha con tres tarjetas y marca lo que cada estadística revela; la decisión de publicarlas es del motor de políticas. Las políticas y los datos del simulador son ficticios y sintéticos.

**Prerrequisito:** Medallion (capas Bronze, Silver y Gold) y Data Lineage (de qué activo se deriva cada uno).

**Vistas:** Catálogo y clasificación · Motor de políticas

**Guion del motor:** casos `M22`, `M22b`, `M23`

**Variantes:**

- `m22` · M22 · Consulta del catálogo con estadísticas ocultas (solicitud `M22`): El catálogo describe la estructura del activo pero oculta las estadísticas: enseña que la ficha (metadatos técnicos, de negocio y operativos) es útil sin entregar ningún valor.
- `m22b` · M22b · Estadísticas de columnas poco sensibles (solicitud `M22b`): Aquí el catálogo sí muestra estadísticas, pero de columnas poco sensibles: enseña que el catálogo puede ser generoso donde el riesgo es bajo.
- `m23` · M23 · Estadísticas que delatan un grupo pequeño (solicitud `M23`): Las estadísticas del catálogo incluyen el mínimo de una columna de conteos: enseña que los metadatos también pueden revelar información (un grupo menor que el umbral) aunque no se lea ninguna fila.

**Conceptos núcleo:** `quasi-identifier`, `metadata` · **de apoyo:** `metadata-catalog`, `data-classification`

**Guion sugerido**

- Pida a cada grupo que prediga qué columnas mostrarían estadísticas antes de abrir cada variante.
- M22: la ficha completa con estadísticas ocultas. Use las tres tarjetas para repasar los tipos de metadatos.
- M22b frente a M23: ambas publican estadísticas; solo M23 delata un grupo pequeño con el mínimo de un conteo.
- Cierre: los metadatos son datos; publicar estadísticas es una decisión de gobernanza.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo con la vista «Catálogo»: la pestaña «Ficha del activo» muestra las tres tarjetas de metadatos.
- Tenga a mano la vista «Motor de políticas» para contrastar la ficha con la decisión del motor.
- Recuerde que los activos, las políticas y los datos son ficticios.

**Secuencia en el simulador**

- Pregunta inicial: «si no puedo leer ninguna fila, ¿qué puedo saber del dato?». Deje que el grupo enumere.
- Abra M22 y recorra las tres tarjetas: técnicos, de negocio y operativos. Pida clasificar cada campo.
- Abra M22b: ¿qué columnas muestran estadísticas y por qué son poco sensibles?
- Abra M23: pida localizar la columna de conteos y su mínimo; compárelo con el umbral de grupo pequeño.
- Cierre: el catálogo también necesita política.

**Para discutir**

- ¿Qué metadatos de negocio ayudan a decidir quién aprueba un acceso?
- ¿Por qué un cuasi-identificador no identifica solo pero sí en combinación?
- ¿Qué estadística omitiría usted del catálogo y por qué?

**Errores frecuentes**

- Creer que los metadatos nunca son sensibles.
- Confundir un cuasi-identificador con un identificador directo.
- Creer que ocultar las filas basta para proteger a los titulares.

**Cómo evaluar**

- El estudiante clasifica un campo de la ficha como técnico, de negocio u operativo.
- Explica por qué un mínimo pequeño en un conteo revela un grupo reducido.

**Conclusión del capítulo:** M22: la ficha de silver.clientes no muestra estadísticas de ninguna columna; 1 revelación: estructura sin valores. El motor decidió «Permitir con obligaciones» (razón principal: rule-permit(P-CAT-REST)) y el registro AUD-000 deja la evidencia. Los metadatos no son neutros: lo que el catálogo publica es también una forma de entregar información.

**Limitaciones**

- La ficha muestra las estadísticas que el motor decidió publicar para esta consulta; no calcula nuevas estadísticas.
- Las notas sobre lo que revelan (cuasi-identificadores, mínimos por debajo del umbral) son lecturas didácticas derivadas de las etiquetas y de las estadísticas, no un análisis de riesgo de reidentificación.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q3-1`, `q3-2`, `q3-3`, `q3-4`

### Capítulo 4 · Clasificación de información

**Objetivo:** Entender la retícula de clasificación, predecir qué cambia cuando una columna se reclasifica y reconocer la deriva de clasificación.

**Pregunta guía:** ¿Qué cambia en las decisiones cuando una columna cambia de nivel, y cómo se detecta la deriva?

**Introducción:** La clasificación ordena la sensibilidad de las columnas en una retícula: público, interno, confidencial y restringido. Algunas reglas se activan solo desde cierto nivel: aquí, la regla de finalidad vigila las columnas confidenciales o superiores. El incidente 4 simula una reclasificación indebida de la columna de correo, que pasa de confidencial a interno. La vista permite elegir un nivel, ver qué dejaría de vigilarse y comparar las clasificaciones de base con las vigentes (deriva). El motor sigue decidiendo cada solicitud con la clasificación que tiene en ese instante; una excepción aprobada por el Owner puede dejar pasar la lectura, pero aquí solo funciona porque la clasificación está degradada: es una señal de alarma, no una solución. Los activos y las políticas son ficticios.

**Prerrequisito:** Capítulo 3 (catálogo y metadatos) y Data Quality / Medallion para la noción de capas y de activos derivados.

**Vistas:** Catálogo y clasificación · Motor de políticas

**Guion del motor:** casos `M03`, `M04`

**Variantes:**

- `m03` · M03 · Lectura de correo antes de la deriva (solicitud `M03`): Con la clasificación original, la lectura de la columna de correo choca con la regla de finalidad: es la línea de base, la que la reclasificación va a alterar.
- `m03-reclasificado` · M03 · La misma lectura tras reclasificar (solicitud `M03-reclasificado`): La misma petición después de que el incidente rebaja la clasificación de la columna: enseña a predecir el efecto de una reclasificación y que cambia la razón, no necesariamente el resultado.
- `m04` · M04 · Otra lectura del mismo activo (solicitud `M04`): Un contraste: una lectura que no depende de la regla de finalidad. Enseña que la reclasificación solo mueve las decisiones que dependen de esa clasificación.
- `m03-excepcion` · M03 · Con una excepción aprobada por el Owner (solicitud `M03-excepcion`): La misma petición con una excepción acotada y con vigencia: enseña que esta excepción solo surte efecto porque el incidente 4 degradó la clasificación de la columna. Es una señal de alarma (la clasificación está mal), no un camino gobernado para abrir lo que la clasificación cierra.

**Conceptos núcleo:** `classification-drift`, `data-classification` · **de apoyo:** `quasi-identifier`, `metadata-catalog`, `default-deny`

**Guion sugerido**

- Antes de abrir la retícula, pida que predigan qué regla dejaría de vigilar la columna si bajara de nivel.
- M03 frente a M03 reclasificado: mismo resultado, otra razón. Insista en que la protección anterior venía de la regla y la actual solo de la denegación por defecto.
- La excepción: acotada a columnas, finalidad y vigencia, con obligaciones. Pregunte por qué funciona: porque la clasificación quedó degradada; si la columna siguiera confidencial, D-FINALIDAD la seguiría vigilando y la excepción (que no cancela esa regla) no abriría nada.
- Cierre: detectar la deriva exige una base contra la que comparar.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo con la pestaña «Retícula de clasificación» (es la inicial).
- Tenga a mano la vista «Motor de políticas» para ver las razones.
- Recuerde que el incidente 4 es simulado y que las políticas son ficticias.

**Secuencia en el simulador**

- Pregunta inicial: «si una columna baja de nivel, ¿se vuelve menos sensible?». Recoja respuestas.
- En la retícula, elija con las flechas un nivel para la columna de correo y lea la predicción.
- Abra M03 y luego su versión reclasificada: compare resultados y razones.
- Lea el bloque de deriva: ¿qué columnas difieren de la base y en qué activos?
- Abra la variante con la excepción y discuta por qué es una señal de alarma: solo funciona porque el incidente 4 degradó la clasificación, y lo correcto es corregir la clasificación, no tapar el síntoma.

**Para discutir**

- ¿Quién debería poder cambiar una clasificación y con qué aprobación?
- ¿Qué señal temprana de deriva usaría en su organización?
- Si una excepción solo funciona porque la clasificación está mal, ¿qué debería hacer el Owner primero?

**Errores frecuentes**

- Creer que bajar la clasificación no cambia las decisiones.
- Creer que la deriva se ve sin una base de comparación.
- Confundir una excepción con una reclasificación.

**Cómo evaluar**

- El estudiante predice qué regla se activa o desactiva con un nivel.
- Explica por qué la deriva se detecta contra una base.

**Conclusión del capítulo:** M03: el motor decidió «Denegar» (razón principal: rule-deny(D-FINALIDAD, correo)). En silver.clientes, 3 columnas difieren de la base (correo). La clasificación vigente de cada columna decide qué reglas se activan: reclasificar no es un cambio cosmético y debe detectarse comparando con la base. Variante: M03 · Lectura de correo antes de la deriva.

**Limitaciones**

- La predicción de la vista lee la política (qué niveles activa la regla de finalidad); no ejecuta el motor.
- La deriva se calcula comparando las clasificaciones vigentes con la base de la ejecución; el simulador no explica por qué ocurrió.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q4-1`, `q4-2`, `q4-3`, `q4-4`

### Capítulo 5 · Políticas y estándares

**Objetivo:** Leer una política como reglas con precedencia, seguir al motor paso a paso y comparar dos versiones de la misma política.

**Pregunta guía:** ¿Qué regla manda cuando varias aplican y qué cambia entre una versión de la política y otra?

**Introducción:** Una política de datos es un conjunto de reglas ordenadas por precedencia: primero las prohibiciones estructurales, después las denegaciones, después los permisos y, por último, la denegación por defecto. La vista muestra la política versionada (versión 1 y versión 2, esta última vigente desde un instante posterior), qué reglas apuntan a cada solicitud y qué cambia entre versiones. El motor combina las reglas con «la denegación prevalece» y una condición indeterminada no concede. El capítulo abre en el inicio de la ejecución para que se pueda seguir paso a paso. El motor y las políticas son didácticos y ficticios.

**Prerrequisito:** Capítulo 1 (el motor de decisión de acceso) y capítulo 4 (la clasificación decide qué reglas aplican).

**Vistas:** Motor de políticas · Matriz de permisos

**Guion del motor:** casos `M01`, `M12`, `M04`, `M21`

**Variantes:**

- `m12` · M12 · Un permiso y una prohibición estructural (solicitud `M12`): Aplica un permiso (P-PUBLISH-GOLD) y también una prohibición estructural (D-GOLD-RESTRINGIDO): enseña la precedencia, porque ningún permiso supera una denegación.
- `m04` · M04 · Sin permiso aplicable (solicitud `M04`): No aplica ninguna regla de permiso: enseña la denegación por defecto, que es la política cuando nadie concede.
- `m21` · M21 · Condición indeterminada (solicitud `M21`): A la regla le falta un atributo del sujeto: enseña que una condición indeterminada no concede y que se deniega.
- `m01` · M01 · Lectura agregada bajo la versión 1 (solicitud `M01`): Un permiso con obligaciones bajo la versión 1: la línea de base para comparar versiones.
- `m01-v2` · M01 · La misma lectura bajo la versión 2 (solicitud `M01-v2`): La misma petición bajo la versión 2: enseña que cambiar el estándar cambia lo que se entrega sin tocar la solicitud.

**Conceptos núcleo:** `data-policy`, `deny-overrides` · **de apoyo:** `default-deny`, `policy-obligation`, `data-classification`

**Guion sugerido**

- Empiece en la pestaña de la política: lea los niveles de precedencia antes de abrir ninguna variante.
- M12 y M04 se deniegan por motivos distintos: en M12 hay un permiso, pero la prohibición estructural prevalece; en M04 no hay ningún permiso.
- M21: la condición no se puede evaluar; la política no adivina.
- M01 frente a M01 bajo la versión 2: una misma petición recibe un resultado distinto con otro estándar.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo en la pestaña «Política versionada y precedencia».
- Use el selector de versión para comparar v1 y v2.
- Recuerde que las políticas y el motor son ficticios y didácticos.

**Secuencia en el simulador**

- Pregunta inicial: «si dos reglas se contradicen, ¿cuál debería ganar?». Recoja respuestas.
- Lea los cuatro niveles de precedencia y la regla de combinación.
- Abra M12 y M04: pida explicar por qué ambas se deniegan y en qué se diferencian (en M12 sí hay un permiso que aplica).
- Abra M21: ¿qué falta y por qué no se concede?
- Compare M01 con su repetición bajo la versión 2 y lea el bloque de cambios entre versiones.

**Para discutir**

- ¿Por qué la denegación prevalece sobre el permiso?
- ¿Quién debe aprobar un cambio de versión de la política?
- ¿Qué evidencia necesita para saber con qué versión se decidió?

**Errores frecuentes**

- Creer que un permiso anula una denegación.
- Creer que lo indeterminado se resuelve a favor de quien pide.
- Creer que una nueva versión reescribe decisiones pasadas.

**Cómo evaluar**

- El estudiante enumera el orden de precedencia.
- Explica un cambio entre versiones con un ejemplo de la ejecución.

**Conclusión del capítulo:** M12: la política v1 tiene 19 reglas y 2 reglas apuntan a la solicitud. El motor decidió «Denegar» (razones: structural-deny(D-GOLD-RESTRINGIDO, correo) y rule-permit(P-PUBLISH-GOLD)). La precedencia ordena las reglas; la versión determina qué estándar se aplica. Variante: M12 · Un permiso y una prohibición estructural.

**Limitaciones**

- La vista lee las reglas y los estados que ya calculó el motor; no vuelve a evaluar la política.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q5-1`, `q5-2`, `q5-3`, `q5-4`

### Capítulo 6 · RBAC y ABAC

**Objetivo:** Distinguir el control por roles (RBAC) del control por atributos (ABAC) y leer una matriz sujeto × recurso × finalidad con las dos lentes.

**Pregunta guía:** ¿Basta con saber el rol del sujeto, o importan también sus atributos y la finalidad?

**Introducción:** El control de acceso basado en roles (RBAC) pregunta quién eres: si tu rol tiene el permiso, pasas. El control basado en atributos (ABAC) pregunta además cómo eres y para qué: la regla compara atributos del sujeto, del recurso y la finalidad. La vista tiene una matriz con una fila por sujeto y una columna por recurso y finalidad; con la lente RBAC solo se ve si el rol alcanza el permiso, y con la lente ABAC se ve la condición y la decisión del motor. Dos analistas con el mismo rol pueden recibir resultados distintos. Los sujetos, las políticas y los datos son ficticios y sintéticos.

**Prerrequisito:** Capítulo 5 (políticas y precedencia) y capítulo 2 (roles y matriz RACI).

**Vistas:** Matriz de permisos · Motor de políticas

**Guion del motor:** casos `M01`, `M02`, `M05`, `M21`

**Variantes:**

- `m01` · M01 · Analista con atributos completos (solicitud `M01`): La analista lee un agregado con su finalidad y sus atributos registrados: enseña que el rol abre la puerta y los atributos terminan de decidir.
- `m21` · M21 · Mismo rol, atributo sin registrar (solicitud `M21`): Otro sujeto con el mismo rol de analista pero sin un atributo: enseña la diferencia central entre RBAC (el rol coincide) y ABAC (la condición no se puede evaluar).
- `m05` · M05 · Auditoría con un permiso propio (solicitud `M05`): Un permiso pensado para la auditoría: enseña que un rol distinto con su propia finalidad se concede por una regla específica.
- `mkt-v2` · Campaña de marketing bajo la versión 2 (solicitud `MKT-v2`): La misma petición tras endurecer la condición de atributo: enseña que con ABAC un atributo del sujeto que el rol no recoge (la formación en privacidad) puede cambiar el resultado sin cambiar el rol.

**Conceptos núcleo:** `rbac`, `abac` · **de apoyo:** `data-policy`, `default-deny`, `policy-obligation`

**Guion sugerido**

- Empiece con la lente RBAC: pregunte qué decidirían solo con el rol y compárelo después con la lente ABAC.
- M01 frente a M21: mismo rol, resultado distinto por un atributo.
- Marketing v1 frente a v2: el rol no cambia; cambia la política.
- Cierre: el rol es una forma de agrupar permisos; los atributos y la finalidad son lo que acota la decisión.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo con la matriz en la lente RBAC.
- Alterne a la lente ABAC y a la pestaña de política para ver las reglas.
- Recuerde que las políticas y los sujetos son ficticios.

**Secuencia en el simulador**

- Pregunta inicial: «si dos personas tienen el mismo rol, ¿deben recibir lo mismo?».
- Recorra la matriz con las flechas en la lente RBAC y pida predecir cada celda.
- Cambie a la lente ABAC y compare con la predicción.
- Abra M21 y señale el atributo sin registrar.
- Compare marketing bajo v1 y v2.

**Para discutir**

- ¿Qué ventaja da el RBAC y cuándo se queda corto?
- ¿Qué atributos de un sujeto deberían ser obligatorios?
- ¿Qué coste tiene ABAC en administración?

**Errores frecuentes**

- Creer que el mismo rol implica el mismo acceso.
- Creer que ABAC elimina los roles.
- Creer que una celda vacía es una denegación.

**Cómo evaluar**

- El estudiante predice un resultado con la lente RBAC y explica la diferencia con ABAC.
- Señala el atributo que cambia una decisión.

**Conclusión del capítulo:** M01: el motor decidió «Permitir con obligaciones» (razones: rule-permit(P-ANA-AGG)) con 19 reglas en la política v1. Comparten rol analista: U-ANA y U-ANX, y aun así no reciben lo mismo: el rol es solo una parte de la decisión. Variante: M01 · Analista con atributos completos.

**Limitaciones**

- La lente RBAC se calcula con los roles del sujeto y los permisos que mencionan ese rol; la decisión sigue siendo la del motor, que combina atributos y finalidad.
- La matriz solo contiene las solicitudes del guion del capítulo; una celda vacía no significa denegación.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q6-1`, `q6-2`, `q6-3`, `q6-4`

### Capítulo 7 · Privacidad y finalidad

**Objetivo:** Reconocer que la finalidad declarada es parte de la solicitud: un permiso sin finalidad compatible se deniega, y una finalidad decidida puede no ser la que luego se usa.

**Pregunta guía:** ¿Para qué se pidió el dato, y para qué se usó?

**Introducción:** Tener permiso sobre un dato no basta: el permiso es para un propósito. El motor compara la finalidad de la solicitud con la que admite cada política y cada columna; si ninguna coincide, deniega por defecto. Una excepción aprobada también tiene finalidad y vigencia, y no cambia la política. Y la finalidad decidida al pedir puede no ser la que se usa después: el incidente 3 lo muestra con una campaña que lee con un propósito y usa el dato con otro. Compare las cinco variantes. Las políticas del simulador son ficticias y no afirman cumplimiento de ninguna norma.

**Prerrequisito:** Capítulo 1: la cadena solicitud, decisión, obligación y evidencia.

**Vistas:** Motor de políticas · Comparador · Autorizaciones y excepciones

**Guion del motor:** casos `M01`, `M02`, `M03`, `M13`

**Variantes:**

- `m01` · M01 · Finalidad compatible: permitida con obligación (solicitud `M01`): La solicitud de referencia: el analista pide el agregado con una finalidad que la política admite. Es el punto de comparación de las demás variantes.
- `m02` · M02 · Misma persona, finalidad incompatible (solicitud `M02`): Misma persona y mismo recurso que M01 con otra finalidad: enseña que un permiso sin finalidad compatible se deniega por defecto.
- `m03` · M03 · Finalidad no admitida por la columna (solicitud `M03`): La columna pedida solo admite ciertas finalidades: enseña que la finalidad se compara con la de cada columna, no solo con la del rol.
- `m13a` · M13a · Excepción con alcance y vigencia (solicitud `M13a`): Una excepción aprobada permite una lectura que la política no permitía: enseña que la excepción también tiene finalidad y vigencia, y que no cambia la política.
- `inc3` · Incidente 3 · Uso distinto de la finalidad decidida (solicitud `M01-campana`): La decisión fue para una finalidad y el uso registrado fue otro: enseña que la finalidad se decide al pedir pero también se cumple al usar.

**Conceptos núcleo:** `purpose-limitation`, `data-subject-consent` · **de apoyo:** `data-subject`, `default-deny`, `policy-obligation`, `fitness-for-purpose`

**Guion sugerido**

- Antes de abrir M02, pida predecir qué cambia respecto de M01 si es la misma persona.
- M03: la finalidad se compara también con la de cada columna. Pregunte qué columna lo impide.
- M13a: una excepción no es una política nueva. Marque su alcance, su finalidad y su vigencia en la vista de concesiones de acceso («Autorizaciones»).
- Incidente 3: la decisión fue correcta y el uso no. Pregunte qué control lo habría detectado.

**Duración sugerida:** 20 min

**Preparación**

- Abra el capítulo en modo Exploración. Use la vista «Motor de políticas» para la decisión y «Autorizaciones» para las excepciones.
- Recuerde que las políticas son ficticias y los datos, sintéticos.

**Secuencia en el simulador**

- Pregunta inicial: «si alguien tiene permiso para leer un dato, ¿puede usarlo para cualquier cosa?». Deje que el grupo la responda.
- Compare M01 y M02: misma persona, otra finalidad. Pida predecir la decisión.
- M03: la finalidad también se compara con la de cada columna.
- M13a: abra la vista de autorizaciones y lea el alcance de la excepción, su finalidad y su vigencia.
- Cierre con el incidente 3: la decisión no cambia, pero el uso registrado sí.

**Para discutir**

- ¿Quién verifica que el uso coincide con la finalidad declarada?
- ¿Qué diferencia hay entre una excepción y una política nueva?

**Errores frecuentes**

- Creer que el rol basta para leer con cualquier finalidad.
- Creer que una excepción modifica la política, o que no caduca.

**Cómo evaluar**

- El estudiante explica por qué una misma persona recibe decisiones distintas según la finalidad.
- Distingue la finalidad decidida de la finalidad usada.

**Conclusión del capítulo:** M01: finalidad analisis-comercial; 1 política apuntó a la solicitud y la decisión fue «Permitir con obligaciones» (razón principal: rule-permit(P-ANA-AGG)). La finalidad forma parte de la solicitud: sin una finalidad compatible no hay permiso.

**Limitaciones**

- El simulador compara la finalidad declarada con la admitida; no verifica el uso real de los datos fuera de lo que registra el punto de aplicación.
- Las finalidades son una lista cerrada y ficticia. Una base legal real tiene matices que aquí no se modelan.
- Analogía pedagógica; no implementa la ley. La Ley 1581 de 2012 (art. 4) recoge, en el literal b, el principio de finalidad (el tratamiento obedece a una finalidad legítima, informada al Titular) y, en el literal f, el de acceso y circulación restringida. Fuente: http://www.secretariasenado.gov.co/senado/basedoc/ley_1581_2012.html
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q7-1`, `q7-2`, `q7-3`, `q7-4`

### Capítulo 8 · Minimización

**Objetivo:** Reconocer que la minimización la exige la política y la ejecuta el punto de aplicación: quien pide todo recibe solo lo que su finalidad necesita.

**Pregunta guía:** ¿Qué pidió quien solicitó y qué necesitaba realmente?

**Introducción:** Pedir todo es fácil; necesitar todo, casi nunca. La política declara qué columnas necesita cada finalidad y, cuando una solicitud pide más, el punto de aplicación recorta la proyección antes de entregar: lo que no se necesita no sale. Una columna que el resultado conserva puede llegar transformada. Y a veces minimizar es negar: si ninguna política permite la lectura, no hay nada que recortar. Compare las cuatro variantes y lea, en la vista del comparador, qué se recortó y qué se transformó. Las políticas del simulador son ficticias.

**Prerrequisito:** Capítulo 1 (la cadena de decisión) y capítulo 7 (la finalidad forma parte de la solicitud).

**Vistas:** Motor de políticas · Comparador

**Guion del motor:** casos `M24`, `M01`, `M03`, `M04`

**Variantes:**

- `m24` · M24 · Pedir todo y recibir lo necesario (solicitud `M24`): Una solicitud de todas las columnas con una finalidad que necesita pocas: enseña que la política exige la proyección y que la minimización la ejecuta el punto de aplicación.
- `m01` · M01 · Agregado: ya es mínimo (solicitud `M01`): Un agregado por ciudad: enseña que pedir un resultado agregado es una forma de minimizar, y que aun así se suprimen los grupos pequeños.
- `m03` · M03 · Una columna que la finalidad no necesita (solicitud `M03`): Pedir una columna que la finalidad no admite: enseña que minimizar a veces es negar, no recortar.
- `m04` · M04 · Filas de clientes sin regla que las permita (solicitud `M04`): Pedir filas de clientes sin una política que las permita: enseña que sin permiso no hay proyección posible y que se deniega por defecto.

**Conceptos núcleo:** `data-minimization` · **de apoyo:** `policy-obligation`, `small-group-suppression`, `purpose-limitation`, `pseudonymization`

**Guion sugerido**

- Antes de abrir M24, pida predecir cuántas columnas llegarán de las que se pidieron.
- M24: pase de «Motor de políticas» a «Comparador» y marque cada columna recortada y la que llegó transformada.
- M03 y M04: aquí no hay proyección que hacer; la minimización es una denegación.
- Cierre: lo que se recorta lo decide la política; quien lo ejecuta es el punto de aplicación.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo en modo Exploración. La vista «Comparador» es para quien gobierna el dato: quien solicita no la ve.
- Recuerde que las políticas son ficticias y los datos, sintéticos.

**Secuencia en el simulador**

- Pregunta inicial: «si pido todas las columnas de una tabla, ¿las recibo?». Deje que el grupo la responda.
- Abra M24 y recorra la cadena: la obligación exige la proyección y el punto de aplicación la ejecuta.
- Abra «Comparador» y compare lo pedido con lo entregado, columna a columna.
- M01: un agregado ya es una forma de minimizar. M03 y M04: aquí minimizar es negar.

**Para discutir**

- ¿Quién decide qué columnas necesita una finalidad?
- ¿Qué riesgo queda en lo que sí se entrega?

**Errores frecuentes**

- Creer que minimizar es ocultar columnas en la pantalla.
- Creer que una columna entregada transformada ya es anónima.

**Cómo evaluar**

- El estudiante explica qué columnas se recortaron y por qué.
- Distingue recortar de negar.

**Conclusión del capítulo:** M24: la decisión fue «Permitir con obligaciones» (razón principal: rule-permit(P-SCI)); no se entregaron 4 columnas (nombre, documento, correo y consentimiento_marketing). El punto de aplicación ejecutó project-only, pseudonymize y entregó 8 filas. La política exige lo mínimo y el punto de aplicación lo ejecuta; minimizar no es anonimizar.

**Limitaciones**

- La proyección exigida es la mínima según el catálogo ficticio de finalidades; en una organización real habría que justificar cada columna.
- Minimizar reduce la exposición pero no la elimina: lo que se entrega sigue siendo personal si identifica a alguien.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q8-1`, `q8-2`, `q8-3`, `q8-4`

### Capítulo 9 · Enmascaramiento, anonimización y seudonimización

**Objetivo:** Distinguir tres cosas que suelen confundirse y reconocer el límite de cada una: ni el enmascaramiento ni el seudónimo son anonimización, y el umbral k no basta.

**Pregunta guía:** ¿Se puede volver al dato original, o llegar a una persona, a partir de lo que se entregó?

**Introducción:** Enmascarar oculta parte de un valor; seudonimizar lo reemplaza por otro que solo la clave permite relacionar con el original; anonimizar sería no poder identificar a nadie, ni siquiera combinando datos, y es mucho más difícil de lograr. Este capítulo no enseña una técnica salvadora: enseña su límite. Un seudónimo calculado sin clave se revierte con un diccionario. Dos totales que cumplen el umbral k se restan y aíslan a un titular. Y una columna enmascarada se puede usar para ordenar sin revelar su valor. Use la vista del comparador para comparar el original con lo entregado. Las políticas del simulador son ficticias.

**Prerrequisito:** Capítulo 8: la minimización y la proyección que ejecuta el punto de aplicación.

**Vistas:** Comparador · Motor de políticas

**Guion del motor:** casos `M05`, `M19`, `M24`, `M25`

**Variantes:**

- `m05` · M05 · Enmascarar para auditoría (solicitud `M05`): El auditor recibe documento y correo enmascarados: enseña qué es enmascarar y que cada titular sigue siendo distinguible, es decir, que no es anonimizar.
- `m24` · M24 · Seudónimo en lugar del identificador (solicitud `M24`): El identificador del cliente llega como seudónimo: enseña qué protege la clave y qué pasa si el seudónimo se calcula sin ella.
- `m19a` · M19 · Primera de dos consultas permitidas (solicitud `M19-A-v1`): Un total que cumple el umbral k: es la mitad de una resta. Enseña que k protege cada respuesta, no la diferencia entre dos.
- `m19v2` · M19 · La segunda consulta, bloqueada por diferenciación (solicitud `M19-B-v2`): La política v2 niega la segunda consulta del par: enseña el control que corta la reconstrucción y su costo, que es negar una consulta válida por sí sola.
- `m25` · M25 · Ordenar por una columna enmascarada (solicitud `M25`): El orden se calcula sobre el valor protegido: enseña que una columna enmascarada no filtra el orden real, pero tampoco sirve para ordenar con sentido.

**Conceptos núcleo:** `anonymization`, `pseudonymization` · **de apoyo:** `data-masking`, `k-anonymity`, `differencing-attack`, `small-group-suppression`

**Guion sugerido**

- M05: abra «Comparador» y pregunte si, viendo solo el resultado, el auditor podría distinguir a dos titulares.
- M24: el seudónimo con clave y el mismo seudónimo sin clave no tienen el mismo riesgo.
- M19: use el par de consultas. Pida predecir qué se obtiene al restar antes de abrir la diferencia.
- M25: pregunte qué se revela al ordenar por una columna que no se puede leer.
- Cierre: ninguna de las tres cosas es anonimizar, y el umbral k no basta.

**Duración sugerida:** 25 min

**Preparación**

- Abra el capítulo en modo Exploración. «Comparador» es para quien gobierna el dato: quien solicita no la ve.
- Recuerde que las políticas son ficticias y los datos, sintéticos.

**Secuencia en el simulador**

- Pregunta inicial: «si un campo está enmascarado, ¿el dato es anónimo?». Anote las respuestas.
- M05: compare original y protegido. Cuente los valores distintos antes y después.
- M24: el seudónimo. Pida predecir qué pasa si se calcula sin clave.
- M19: el par de totales. Pida restar y luego abra la diferencia; después compare con la consulta bloqueada.
- M25: el orden sobre el valor protegido.

**Para discutir**

- ¿Qué haría falta para que un resultado fuera anónimo de verdad?
- ¿Qué cuesta bloquear una consulta que por sí sola es válida?

**Errores frecuentes**

- Llamar anónimo a un dato enmascarado o seudonimizado.
- Creer que cumplir el umbral k en cada respuesta basta.

**Cómo evaluar**

- El estudiante distingue enmascarar, seudonimizar y anonimizar con un ejemplo del simulador.
- Explica cómo dos respuestas válidas se restan y aíslan a un titular.

**Conclusión del capítulo:** M05: la decisión fue «Permitir con obligaciones» (razón principal: rule-permit(P-AUD)). En «documento» se transformaron 8 celdas, pero quedan 8 valores protegidos distintos para 8 originales. Enmascarar oculta parte del valor; no vuelve anónimo al titular, porque cliente y ciudad siguen en claro.

**Limitaciones**

- El simulador no demuestra anonimización ni mide riesgo de reidentificación: muestra tres límites concretos sobre datos sintéticos.
- El umbral k es un solo control, con un valor fijo y ficticio; no equivale a un modelo de privacidad formal. Es una frecuencia mínima por celda de la respuesta, análoga al k, y no el k-anonimato de una publicación completa.
- La clave del seudónimo del simulador es pública (viaja en el paquete de la aplicación): lo que se enseña (la propiedad I15) solo vale dentro del modelo y no protege nada real.
- El control de diferenciación solo detecta pares de consultas; combinaciones de tres o más no se vigilan.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q9-1`, `q9-2`, `q9-3`, `q9-4`, `q9-5`

### Capítulo 10 · Ciclo de vida y retención

**Objetivo:** Seguir una supresión desde que se pide hasta que se completa: qué se ejecuta, qué se aplaza por una conservación justificada, quién queda en cuarentena y cómo se detectan las dos formas de fallar.

**Pregunta guía:** ¿Cuándo se suprime de verdad un dato, y qué lo detiene?

**Introducción:** Suprimir no es un solo acto. La solicitud de un titular se divide en unidades (contacto, resto y fila) y cada una se ejecuta, se difiere o se programa. Una conservación justificada frena la supresión de lo que cubre, y el titular queda en cuarentena para no alimentar análisis mientras tanto. Cuando la conservación se levanta, el ciclo de vida completa lo diferido. Dos incidentes enseñan lo que sale mal: dejar vencer un plazo de retención (incidente 7) y suprimir lo que una conservación obligaba a conservar (incidente 8). Un detector los encuentra en la ejecución. Las políticas del simulador son ficticias.

**Prerrequisito:** Capítulo 1 (la cadena de decisión) y los conceptos de retención y conservación de los datos.

**Vistas:** Ciclo de vida · Motor de políticas

**Guion del motor:** casos `M14`

**Variantes:**

- `m14` · M14 · Supresión frenada por una conservación (solicitud `M14`): El flujo sano: se ejecuta lo que se puede, se difiere lo que una conservación justificada frena y se completa al levantarse. Es la referencia de los dos incidentes.
- `inc7` · Incidente 7 · Retención excedida (solicitud `M14`): Un titular se da de baja y el ciclo de vida no se ejecuta a tiempo: enseña el detector de registros fuera de retención. Lee su propia ejecución; el motor muestra el flujo sano.
- `inc8` · Incidente 8 · Eliminación indebida (solicitud `M14`): La supresión ignora la conservación: enseña el detector que encuentra una unidad suprimida y conservada a la vez. Lee su propia ejecución; el motor muestra el flujo sano.

**Conceptos núcleo:** `legal-hold`, `retention` · **de apoyo:** `deferred-deletion`, `quarantine`, `policy-obligation`

**Guion sugerido**

- M14: abra «Ciclo de vida» y recorra la matriz de unidades de izquierda a derecha, de un instante al siguiente.
- Pregunte qué habría pasado si se hubiera suprimido todo en el primer instante.
- Incidente 7: el ciclo no se ejecutó a tiempo. Pida predecir cuántos registros quedan fuera de retención.
- Incidente 8: se suprimió lo que debía conservarse. Compare con el flujo sano de M14.

**Duración sugerida:** 25 min

**Preparación**

- Abra el capítulo en modo Exploración. Use «Ciclo de vida» para las unidades y «Motor de políticas» para la decisión de M14.
- Recuerde que las políticas son ficticias y los datos, sintéticos.

**Secuencia en el simulador**

- Pregunta inicial: «un titular pide que se borren sus datos, ¿se borra todo ya?». Anote las respuestas.
- M14: lea la conservación y la matriz de unidades. Señale qué se ejecutó y qué se difirió.
- Cuarentena: pregunte qué pasa con los datos del titular mientras tanto.
- Incidente 7: el detector de registros fuera de retención.
- Incidente 8: el detector de contradicciones. Compare con M14.

**Para discutir**

- ¿Quién decide que una conservación justificada prevalece sobre la supresión?
- ¿Qué pasa con lo que queda en cuarentena si nadie levanta la conservación?

**Errores frecuentes**

- Creer que suprimir es un solo acto instantáneo.
- Creer que el detector evita el incidente: solo lo encuentra.

**Cómo evaluar**

- El estudiante explica qué se ejecutó, qué se difirió y por qué.
- Distingue los dos incidentes y qué detector encuentra cada uno.

**Conclusión del capítulo:** M14: 9 unidades ejecutadas (la primera, en t = 20), con la conservación H-01 levantada en t = 30. El titular pasó por cuarentena y, al levantarse la conservación, el ciclo de vida completó la supresión. Nada se suprimió de forma indebida.

**Limitaciones**

- El ciclo de vida del simulador es una secuencia de instantes enteros; en una organización real intervienen copias de seguridad, réplicas y procesos que aquí no se modelan.
- El motivo de la conservación es ficticio y no corresponde a ningún requisito legal real.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q10-1`, `q10-2`, `q10-3`, `q10-4`

### Capítulo 11 · Contratos y responsabilidades

**Objetivo:** Reconocer que un contrato de datos es una promesa del productor al consumidor que se puede violar de cuatro formas, que su violación no es lo mismo que una decisión de acceso incorrecta y que alguien responde por ella.

**Pregunta guía:** ¿Qué prometió el productor y qué recibió el consumidor?

**Introducción:** La política decide quién puede leer; el contrato dice qué se promete entregar. Un contrato de datos fija el esquema, la clasificación máxima, las finalidades admitidas, la frescura y quién responde. Obliga a las dos partes: el productor se compromete a entregar lo prometido y el consumidor, a usarlo solo para las finalidades pactadas. Se viola de cuatro formas: un esquema distinto, una clasificación superada, una finalidad que el contrato no incluye o datos más viejos de lo prometido. Puede violarse sin que ninguna política se haya incumplido, y a la inversa. Compare las cuatro variantes con el contrato cumplido y busque qué columna del esquema, qué finalidad o qué plazo falla. Los contratos del simulador son ejemplos ficticios.

**Prerrequisito:** Capítulos 1 y 7: la decisión de acceso y la finalidad. Idea general de contrato de datos y de nivel de servicio.

**Vistas:** Contrato de datos · Motor de políticas

**Guion del motor:** casos `M01`, `M24`, `M17b`

**Variantes:**

- `cumplido` · Contrato cumplido (solicitud `M01`): La entrega coincide con lo prometido en esquema, clasificación, finalidad y frescura: es el punto de comparación y enseña qué significa cumplir un contrato.
- `finalidad-violada` · Finalidad distinta de la pactada (solicitud `M01-campana`): La entrega se usa para una finalidad que el contrato no incluye: enseña que el contrato se viola aunque la decisión de acceso haya sido correcta (incidente 3).
- `esquema-roto` · Esquema distinto del prometido (solicitud `M24`): El productor entrega columnas que no son las del contrato: enseña que un cambio de esquema rompe al consumidor aunque nadie haya violado ninguna política.
- `sla-incumplido` · Nivel de servicio incumplido (solicitud `M17b`): Los datos llegan más viejos de lo prometido: enseña que el contrato también compromete la frescura, no solo el contenido.

**Conceptos núcleo:** `data-contract`, `contract-violation` · **de apoyo:** `sla`, `purpose-limitation`, `fitness-for-purpose`

**Guion sugerido**

- Cumplido: lea el contrato y la entrega columna a columna antes de abrir la comprobación.
- Finalidad violada: pregunte si la política habría permitido la lectura y qué control detectó el uso distinto.
- Esquema roto: busque qué columna cambió de tipo o falta.
- Nivel de servicio: pregunte cuánto tarda en notarse un dato viejo.

**Duración sugerida:** 20 min

**Preparación**

- Abra el capítulo en modo Exploración. «Contrato» muestra lo prometido y lo entregado; «Motor de políticas» muestra la decisión de acceso.
- Los contratos son ejemplos ficticios.

**Secuencia en el simulador**

- Pregunta inicial: «si el productor cambia una columna, ¿quién se entera y quién responde?». Anote las respuestas.
- Variante cumplida: lea lo prometido y lo entregado.
- Finalidad violada: compare la decisión con el uso registrado.
- Esquema roto y nivel de servicio: busque la diferencia en cada tabla.

**Para discutir**

- ¿Quién debería detectar que un contrato se violó?
- ¿Puede violarse un contrato sin violarse ninguna política?

**Errores frecuentes**

- Creer que un contrato es una política.
- Creer que cumplir el contrato prueba que los datos son de calidad.

**Cómo evaluar**

- El estudiante nombra qué parte del contrato se violó en cada variante.
- Distingue el contrato de la política de acceso.

**Conclusión del capítulo:** DC-TABLERO: la entrega cumple el contrato en esquema, clasificación, finalidad y frescura (edad 2, máximo 7). Cumplir el contrato no es lo mismo que cumplir las políticas: son dos controles distintos.

**Limitaciones**

- Los cuatro contratos son ejemplos ficticios con valores fijos; el simulador no negocia ni versiona contratos.
- La responsabilidad se asigna a un rol del catálogo; en una organización real también hay acuerdos entre equipos que aquí no se modelan.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q11-1`, `q11-2`, `q11-3`, `q11-4`

### Capítulo 12 · Calidad como control

**Objetivo:** Distinguir la calidad técnica de un dato, que es lo único que ve la puerta de calidad antes de Gold, de su adecuación al propósito, y reconocer que ninguna de las dos sustituye a la política que decide.

**Pregunta guía:** ¿Un dato con calidad aprobada sirve para cualquier uso?

**Introducción:** La calidad también es un control: antes de publicar en Gold, la política exige que el activo de origen tenga la calidad aprobada. Esa puerta mira un solo dato técnico, el estado de calidad del origen, y es una condición de un permiso: quien decide sigue siendo la política. Pero un dato técnicamente perfecto puede no servir para lo que se quiere hacer con él: un agregado alimenta un tablero y no sirve para decidir sobre una persona. Compare las cuatro variantes: cambie la calidad del origen, publique algo prohibido y pida el mismo agregado con otra finalidad. La adecuación que muestra el simulador es un ejemplo declarativo, no una política. Las políticas son ficticias.

**Prerrequisito:** Data Quality (adecuación al propósito) y arquitectura Medallion (Bronze, Silver y Gold), y los roles y la política de las vistas anteriores; aquí solo se citan.

**Vistas:** Motor de políticas · Indicadores

**Guion del motor:** casos `M02`, `M12`, `M28`

**Variantes:**

- `m28r` · M28 · Calidad rechazada: la puerta cierra (solicitud `M28-rechazada`): La política de publicación en Gold exige calidad aprobada en el origen: con la calidad rechazada la condición falla, la política no aplica y la publicación cae en la denegación por defecto.
- `m28a` · M28 · Calidad aprobada: la puerta abre (solicitud `M28-aprobada`): La misma publicación del mismo ingeniero con la calidad aprobada: solo cambia el estado de calidad del origen. Enseña que la puerta es una condición de un permiso y que el permiso lo da la política.
- `m12` · M12 · Calidad aprobada, publicación prohibida (solicitud `M12`): El origen pasa la puerta y, aun así, publicar correos en Gold se deniega: la calidad es necesaria para publicar, no suficiente, y una prohibición estructural prevalece sobre cualquier permiso.
- `m02` · M02 · Dato con calidad, finalidad inadecuada (solicitud `M02`): Un agregado con calidad aprobada que sirve a un tablero no sirve para actuar sobre una persona: enseña que la adecuación al propósito es otra pregunta distinta de la calidad técnica.

**Conceptos núcleo:** `quality-gate`, `fitness-for-purpose` · **de apoyo:** `default-deny`, `deny-overrides`, `policy-decision-point`

**Guion sugerido**

- Antes de abrir M28, pida predecir qué cambia si solo se modifica el estado de calidad del origen.
- M28: use el panel de Indicadores (calidad como control) para ver el estado de calidad en el instante de cada publicación.
- M12: la calidad está aprobada y la publicación se deniega; pregunte cuál de las dos cosas decide.
- M02: abra la matriz de adecuación y recorra las celdas con las flechas; compare el agregado de Gold con el de Silver.
- Cierre: la calidad es una condición del permiso, la adecuación es otra pregunta y la decisión es de la política.

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo en modo Exploración: la cadena completa de M28 con la calidad rechazada aparece al cargar.
- Tenga a mano el panel de Indicadores, que muestra la calidad de cada activo, la puerta y la matriz de adecuación.

**Secuencia en el simulador**

- Pregunta inicial: «si un dato tiene calidad aprobada, ¿sirve para cualquier uso?». Anote las respuestas antes de abrir la puerta de calidad.
- Recorra M28 con la calidad rechazada y después aprobada. Pida señalar qué dato de la solicitud o del contexto cambió.
- Abra M12: la calidad del origen está aprobada y la publicación se deniega. Pregunte qué control decide.
- Cierre con M02 y la matriz de adecuación: el mismo agregado sirve a un tablero y no a una finalidad que actúa sobre una persona.

**Para discutir**

- ¿Qué aporta la puerta de calidad que no aporta la política, y al revés?
- ¿Quién debería definir el criterio de adecuación de un dato para un propósito?

**Errores frecuentes**

- Creer que calidad aprobada equivale a «sirve para todo uso».
- Creer que la puerta de calidad concede el permiso: solo es una condición del permiso.
- Creer que la matriz de adecuación es una política del motor: es un ejemplo declarativo.

**Cómo evaluar**

- El estudiante explica por qué una publicación se deniega con la calidad rechazada y se permite con la aprobada.
- Distingue, con un ejemplo de la matriz, calidad técnica de adecuación al propósito.

**Conclusión del capítulo:** M28-rechazada: Denegar (razones: condition-false y default-deny). La puerta de calidad falla: silver.ventas tiene calidad «rechazada» y la política exige «aprobada». La adecuación de silver.ventas a la finalidad operacion-plataforma: no apto (falla calidad técnica). La calidad técnica es necesaria y no suficiente: decide la política, y que el dato sirva para el propósito es otra pregunta.

**Limitaciones**

- La calidad del simulador tiene dos estados por activo (aprobada o rechazada): no mide dimensiones de calidad ni ejecuta reglas de calidad sobre los datos.
- La adecuación al propósito de este capítulo es un ejemplo declarativo con tres criterios (calidad técnica, granularidad por titular y consentimiento disponible), no una política ni un algoritmo de calidad.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q12-1`, `q12-2`, `q12-3`, `q12-4`

### Capítulo 13 · Linaje y auditoría

**Objetivo:** Leer una cadena de auditoría con hash, verificar su integridad, detectar y recuperar una evidencia perdida con la conciliación, y comprobar que reevaluar con lo guardado reproduce la decisión.

**Pregunta guía:** ¿Cómo se prueba que el registro de decisiones está completo y no fue alterado?

**Introducción:** Cada decisión deja un registro encadenado: guarda el hash del anterior, así que quitar o cambiar una entrada rompe la cadena. Pero una cadena íntegra no prueba que esté completa: si un punto de aplicación deja de registrar, la cadena sigue válida. Para eso están los huecos en la numeración propia de cada punto y la conciliación de lo entregado contra lo registrado. En este capítulo el incidente 10 pierde en silencio registros, se detecta y se recupera. Al final, reevaluar una decisión con lo guardado debe dar lo mismo. Las políticas son ficticias y el hash es didáctico.

**Prerrequisito:** Los capítulos de la política y el motor (decisión y razones) y el ciclo de vida de las autorizaciones; aquí solo se citan.

**Vistas:** Auditoría · Análisis de impacto

**Guion del motor:** casos `M01`, `M03`, `M05`, `M16`, `M15`; incidentes activos desde el inicio `missing-audit-evidence`

**Variantes:**

- `m01` · M01 · Cadena íntegra tras la recuperación (solicitud `M01`): El primer registro de la cadena: cada entrada guarda el hash de la anterior, así que quitar o cambiar una se nota al verificar.
- `m03` · M03 · Registro perdido y recuperado (incidente 10) (solicitud `M03`): El PEP perdió en silencio el registro de esta denegación: dejó un hueco en pepSeq y un acceso sin decisión. La recuperación lo reprocesó y lo añadió al final de la cadena.
- `m05` · M05 · Hueco que solo la conciliación ve (solicitud `M05`): El último registro del PEP se pierde y no deja hueco visible en pepSeq: solo la conciliación de lo entregado contra lo registrado lo detecta.
- `m16` · M16 · Reevaluar con lo guardado reproduce la decisión (solicitud `M16`): El registro guarda la forma de la solicitud, el hash de política y el digest del contexto: con eso se repite la decisión y da lo mismo, sin guardar literales.

**Conceptos núcleo:** `tamper-evident-log`, `audit-reconciliation` · **de apoyo:** `data-lineage`, `impact-analysis`, `policy-enforcement-point`

**Guion sugerido**

- Abra en M03: compare el estado al detectar con el final y pida señalar qué cambió con la recuperación.
- M05: pregunte por qué no hay hueco visible y cómo se encontró igual.
- M16: pulse reevaluar y compare ambos resultados; ningún literal aparece en el registro.
- La vista de impacto muestra el linaje de versiones: lo decidido con v1 sigue decidido con v1.

**Duración sugerida:** 20 min

**Preparación**

- Abra el capítulo: la cadena completa aparece al cargar (la reproducción abre al final).
- Tenga a mano la vista de auditoría para comparar el estado al detectar y el final.

**Secuencia en el simulador**

- Pregunta inicial: «si la cadena se verifica, ¿está completo el registro?». Anote las respuestas.
- Recorra la cadena en M01: cada entrada y el hash que la une a la anterior.
- Abra M03 y M05: el estado al detectar frente al final; qué ve cada control (huecos, conciliación).
- Cierre con M16: reevaluar con lo guardado y la revisión de que el registro no guarda literales.

**Para discutir**

- ¿Qué controles harían falta si el PEP fallara también al enviar el registro?
- ¿Quién debería poder reprocesar registros y cómo se audita ese reproceso?

**Errores frecuentes**

- Creer que una cadena válida prueba un registro completo.
- Creer que un hueco siempre es visible: el último registro perdido no deja hueco.
- Creer que el hash didáctico protege contra un atacante real.

**Cómo evaluar**

- El estudiante distingue qué detecta la cadena, qué detectan los huecos y qué detecta la conciliación.
- Explica por qué reevaluar con lo guardado reproduce la decisión.

**Conclusión del capítulo:** La cadena final tiene 4 registros y se verifica íntegra; tras la recuperación quedan 0 huecos y 0 hallazgos de conciliación. Al detectarlo había 2 accesos sin registro. M01: Permitir con obligaciones; reevaluar con lo guardado reproduce la decisión. La cadena hace visible la alteración; la completitud la verifican los huecos y la conciliación.

**Limitaciones**

- El hash de la cadena es didáctico y no criptográfico: enseña el encadenamiento, no ofrece resistencia real a un atacante.
- La cadena detecta alteración o quita de entradas, no un registro que nunca se escribió: eso lo detectan los huecos de pepSeq y la conciliación.
- Reevaluar repite el motor sobre el contexto congelado de la solicitud; en el simulador es una demostración del invariante de reproducibilidad, no un procedimiento forense.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q13-1`, `q13-2`, `q13-3`, `q13-4`, `q13-5`

### Capítulo 14 · Incidentes y excepciones

**Objetivo:** Distinguir un incidente (falla de un control), un incumplimiento (actuación, sea acceso, uso, conservación o supresión, contraria a la política sin una excepción que la ampare) y una excepción a la política (permiso excepcional con alcance, vigencia y aprobador), y ver cómo se detectan y se recuperan.

**Pregunta guía:** ¿Qué diferencia un incidente, un incumplimiento y una excepción a la política?

**Introducción:** Tres cosas que se confunden y no son lo mismo. Una excepción a la política es un permiso excepcional con alcance, vigencia y aprobador: el acceso está respaldado. Un incumplimiento es una actuación (acceso, uso, conservación o supresión) contraria a la política sin una excepción que la ampare. Un incidente es la falla de un control y puede causar incumplimientos: aquí, una revocación que el punto de aplicación no aplica (incidente 5) y una excepción vencida que una copia local sigue usando (incidente 6). Cada caso del capítulo cae en una de las tres categorías. Las políticas son ficticias.

**Prerrequisito:** La política y el motor, y el ciclo de vida de las autorizaciones y sus revocaciones; aquí solo se citan.

**Vistas:** Motor de políticas · Auditoría · Análisis de impacto

**Guion del motor:** casos `M11`, `M12b`, `M13`, `M15`; incidentes activos desde el inicio `revocation-not-applied`, `expired-exception`

**Variantes:**

- `m13a` · M13 · Excepción vigente y dentro de su alcance (solicitud `M13a`): Una excepción aprobada con alcance y vigencia suple la ausencia de permiso: el acceso se permite sin cambiar la política.
- `m13c` · M13 · Excepción vigente, fuera de su alcance (solicitud `M13c`): Pedir una columna que el alcance de la excepción no cubre: la excepción no aplica y se deniega. No hay incumplimiento, solo una excepción con límites.
- `m13b` · M13 · Excepción vencida con una copia local (incidente 6) (solicitud `M13b`): El motor deniega porque la excepción venció; un PEP con una copia local desactualizada igual entrega. Eso es un incidente y un incumplimiento que la conciliación detecta.
- `m12b` · M12b · Excepción rechazada sobre una prohibición estructural (solicitud `M12b`): Una excepción no puede levantar una prohibición estructural: el borrador se rechaza y queda registrado.
- `m11a` · M11 · Antes de revocar el acceso (solicitud `M11a`): La solicitud anterior a la revocación se permite; la posterior (servida desde la caché, incidente 5) es el incumplimiento que el capítulo detecta en la auditoría.

**Conceptos núcleo:** `data-incident`, `policy-exception` · **de apoyo:** `policy-enforcement-point`

**Guion sugerido**

- Pida clasificar cada variante: excepción, incumplimiento o incidente, antes de abrir la vista de auditoría.
- M13b: es el caso que mezcla las tres; sirve para cerrar la discusión.
- M12b: una excepción no levanta una prohibición estructural.
- La vista de impacto cierra con las excepciones por revisar tras un cambio de política.

**Duración sugerida:** 20 min

**Preparación**

- Abra el capítulo: la auditoría completa aparece al cargar.
- Prepare en la pizarra tres columnas: excepción, incumplimiento e incidente.

**Secuencia en el simulador**

- Pregunta inicial: «un acceso fuera de la política, ¿es una excepción o un incidente?».
- Recorra M13a y M13c: la excepción respalda y tiene límites.
- Abra M13b y M11a: la falla del control (incidente) produce un incumplimiento; la conciliación lo detecta.
- Cierre con M12b: una excepción no puede levantar una prohibición estructural.

**Para discutir**

- ¿Quién aprueba una excepción y cómo se revisa que venza?
- ¿Qué cambia si la caché del PEP dura más tiempo?

**Errores frecuentes**

- Llamar «excepción» a un acceso sin aprobador ni vigencia.
- Creer que el incidente y el incumplimiento son lo mismo.

**Cómo evaluar**

- El estudiante clasifica cada caso con su justificación.
- Explica por qué la excepción vencida deja de respaldar el acceso.

**Conclusión del capítulo:** M13a: Permitir con obligaciones (exception-permit(EX-01)). En la ejecución hay 1 excepción aprobada, 1 borrador rechazado, 3 incumplimientos detectados y 2 incidentes (n.º 5 y n.º 6). La excepción respalda un acceso; el incumplimiento es la actuación contraria a la política sin excepción que la ampare; el incidente es la falla de un control y puede causarlo.

**Limitaciones**

- Las excepciones canónicas no cancelan reglas; el motor permite cancelar denegaciones exceptuables nombradas en `overrides`, nunca las estructurales. Por eso el informe de impacto no señala ninguna con los datos canónicos.
- El detector de incidentes del simulador se apoya en la conciliación: un incidente que no deja rastro entre lo entregado y lo registrado no se detecta.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q14-1`, `q14-2`, `q14-3`, `q14-4`, `q14-5`

### Capítulo 15 · Indicadores y madurez

**Objetivo:** Leer un panel de indicadores de gobernanza de datos con su definición y sus límites, ver cómo un incidente (permisos excesivos) mueve el índice de mínimo privilegio, y situar la madurez como concepto sin puntuarla.

**Pregunta guía:** ¿Qué dice un indicador y qué no dice?

**Introducción:** Un panel de indicadores resume la operación de la gobernanza de datos: activos con Owner, decisiones por resultado, concesiones de acceso, cobertura de auditoría. Cada indicador viene con su definición y sus límites: un número sin ellos engaña. Cuando falta el dato para calcularlo, vale nulo y explica por qué; un nulo no es un cero. El incidente 1 (un rol asignado de más) permite ver un indicador moverse: el índice de mínimo privilegio cambia porque crece lo alcanzable y lo ejercido, y puede incluso subir porque el privilegio de más se ejerce; el exceso lo detecta la revisión de accesos, no el índice. Conviene leer los dos términos del cociente y no solo el resultado. La madurez se cita como concepto: el simulador no la puntúa ni afirma alineación formal con ningún marco. Las políticas son ficticias.

**Prerrequisito:** La auditoría y las autorizaciones de los capítulos anteriores; aquí solo se citan.

**Vistas:** Indicadores · Motor de políticas

**Guion del motor:** casos `M01`, `M03`, `M05`, `M09`, `M26`

**Variantes:**

- `m26sin` · M26 · Sin el rol de más (solicitud `M26-sin-rol`): La solicitud previa de M26: sin el rol de más se deniega. Es el punto de partida del índice de mínimo privilegio.
- `m26con` · M26 · Con el rol de más (incidente 1) (solicitud `M26-con-rol`): Con un rol asignado de más la solicitud se permite: crece lo alcanzable y se ejerce una parte, y el índice de mínimo privilegio se mueve. Compare cuánto crece cada término y no solo el cociente.
- `m01` · M01 · Una decisión que se cuenta (solicitud `M01`): Cada decisión alimenta contadores del panel: los indicadores se derivan de la ejecución, no se escriben a mano.
- `m03` · M03 · Una denegación que se cuenta (solicitud `M03`): Las denegaciones se cuentan por razón: un número alto no dice si el control funciona bien o mal sin leer su definición y límites.

**Conceptos núcleo:** `governance-metric`, `least-privilege` · **de apoyo:** `maturity-model`, `default-deny`

**Guion sugerido**

- Pida primero un pronóstico: ¿sube o baja el índice si se asigna un rol de más y se ejerce? Puede subir, porque el privilegio se ejerce; el exceso lo detecta la revisión de accesos, no el índice.
- M26: compare las dos variantes y el desglose de cuádruplas alcanzables y usadas.
- Recorra los nulos y lea la razón de cada uno.
- Cierre con la nota de madurez: concepto, no puntuación.

**Duración sugerida:** 20 min

**Preparación**

- Abra el panel de indicadores: aparece la ejecución completa.
- Tenga a mano la comparación con y sin el incidente 1.

**Secuencia en el simulador**

- Pregunta inicial: «si todos los indicadores están verdes, ¿la gobernanza de datos funciona?».
- Recorra los grupos del panel y lea la definición y los límites de cada indicador.
- Compare M26 sin rol y con rol de más: el índice de mínimo privilegio y sus dos términos.
- Lea los nulos y la nota de madurez.

**Para discutir**

- ¿Qué indicador agregaría su organización y qué no mediría?
- ¿Qué decisión tomaría con un índice de mínimo privilegio bajo?

**Errores frecuentes**

- Tomar un indicador como veredicto.
- Confundir un nulo con un cero.
- Creer que el simulador evalúa madurez.

**Cómo evaluar**

- El estudiante explica qué crece con el rol de más, hacia dónde se mueve el índice y qué no prueba.
- Distingue un nulo de un cero.

**Conclusión del capítulo:** M26-sin-rol: Denegar. El índice de mínimo privilegio es 6,4 % (línea base, sin el incidente 1; con el incidente puede subir porque el privilegio se ejerce, y el exceso lo detecta la revisión de accesos); 0 indicadores no tienen valor y cada uno explica por qué. Un indicador es una señal para revisar, no un veredicto, y la madurez no se puntúa aquí.

**Limitaciones**

- El índice de mínimo privilegio depende de la longitud de la ejecución: pocas solicitudes dan un índice bajo sin que haya un problema.
- DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez se citan solo como conceptos: el simulador no afirma alineación formal con ninguno.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q15-1`, `q15-2`, `q15-3`, `q15-4`, `q15-5`

### Capítulo 16 · Laboratorio experimental

**Objetivo:** Predecir qué decide el motor de políticas ante una solicitud, con qué razón y con qué obligaciones, y contrastar la predicción con el motor y con un oráculo independiente; después, ejercitar cinco papeles reales y probar un lote sintético.

**Pregunta guía:** ¿Qué decisión, razón y obligaciones espera, y qué le dice una segunda implementación independiente?

**Introducción:** Cada caso es una solicitud de datos sin pistas: usted predice el resultado, la razón principal y las obligaciones, y el simulador ejecuta el motor y lo contrasta con un oráculo escrito de forma independiente. Si coinciden, la decisión es más creíble; si difieren, el simulador muestra la diferencia en lugar de ocultarla. Las actividades le ponen en el papel de quien aprueba accesos, redacta una excepción, ataca por diferencia, decide un cambio o concilia una auditoría, y el lote sintético prueba el motor con cargas generadas con una semilla. Las políticas son ficticias y los datos, sintéticos.

**Prerrequisito:** Los capítulos 1 a 15: la cadena de decisión, las obligaciones, los roles, las excepciones, el ciclo de vida, el impacto de un cambio y la conciliación de la auditoría.

**Vistas:** Laboratorio · Motor de políticas

**Guion del motor:** casos `M01`, `M02`, `M03`, `M05`, `M08`, `M12`, `M16`, `M21`, `M24`, `M13`, `M14`, `M22b`

**Variantes:**

- `a` · A · Agregado con supresión (solicitud `M01`): Una lectura agregada que la política permite con una obligación.
- `b` · B · Otra finalidad (solicitud `M02`): La misma consulta que el caso A con otra finalidad: sin política que la permita.
- `c` · C · Correos sin necesidad (solicitud `M03`): Una columna confidencial pedida con una finalidad que no la admite.
- `d` · D · Auditor con columnas enmascaradas (solicitud `M05`): Una lectura permitida cuyas obligaciones transforman columnas.
- `e` · E · Aprobación de un acceso (solicitud `M08`): Una aprobación de acceso temporal que pide y se autoaprueba quien no es el Owner del activo.
- `f` · F · Publicación de una columna (solicitud `M12`): Una publicación hacia una capa de consumo que una prohibición estructural cubre.
- `g` · G · Filtro por identificador (solicitud `M16`): Un agregado filtrado por una columna que no se puede entregar.
- `h` · H · Atributo ausente (solicitud `M21`): Una condición que no se puede evaluar porque falta un atributo.
- `i` · I · Pedir todo (solicitud `M24`): Una lectura de todas las columnas: se entrega solo lo necesario.
- `j` · J · Excepción vigente (solicitud `M13a`): Una lectura amparada por una excepción temporal.
- `k` · K · Supresión de un titular (solicitud `M14`): Una solicitud de supresión que puede quedar parcialmente diferida.
- `l` · L · Catálogo (solicitud `M22b`): Una consulta de catálogo con estadísticas que se ocultan.

**Conceptos núcleo:** `reference-oracle` · **de apoyo:** `differential-testing`, `synthetic-workload`, `policy-decision-point`, `default-deny`, `policy-obligation`

**Guion sugerido**

- Pida la predicción por escrito antes de pulsar «Ejecutar y contrastar».
- Si el motor y el oráculo difieren en un caso, es un hallazgo: detenga la clase y discútalo.
- Las cinco actividades pueden repartirse por parejas, una por papel.
- El lote sintético sirve para hablar de escala: observe cómo crece el costo con titulares y solicitudes.

**Duración sugerida:** 40 min

**Preparación**

- Abra el capítulo en modo Exploración y elija el caso A.
- Tenga a mano el capítulo 9 (diferenciación) y el 13 y el 14 (auditoría e impacto de un cambio de política).

**Secuencia en el simulador**

- Caso A: cada estudiante predice resultado, razón y obligaciones y luego contrasta.
- Casos B a L: repita con los que el grupo discuta más; use el modo Evaluación para ocultar el resultado.
- Actividades: asigne un papel a cada pareja (cola, excepción, atacante, comité, auditor).
- Lote: ejecute uno pequeño y compare el costo estimado con el medido.

**Para discutir**

- ¿Qué aporta una segunda implementación independiente que no aporta repetir el motor?
- ¿Qué haría si el motor y el oráculo difirieran en un caso real?

**Errores frecuentes**

- Creer que una coincidencia demuestra que la decisión es correcta.
- Creer que la excepción puede anular cualquier prohibición.

**Cómo evaluar**

- El estudiante predice resultado, razón y obligaciones y explica cada diferencia con la solución.
- Redacta una excepción acotada y reconoce por qué una prohibición estructural no se anula.

**Conclusión del capítulo:** M01: el motor decidió «Permitir con obligaciones» (razón principal: Una política lo permite) con 1 obligación; el motor y el oráculo coinciden. En los 12 casos coinciden 12. Una coincidencia aumenta la confianza, no la demuestra: ambas implementaciones podrían compartir un error.

**Limitaciones**

- El oráculo es una segunda implementación del mismo diseño: puede compartir una interpretación equivocada de la especificación.
- El lote sintético mide el motor en este navegador: los tiempos dependen del equipo y no son una promesa de rendimiento.
- Las políticas son ficticias: no constituyen asesoría legal ni afirman cumplimiento de ninguna norma. El simulador no es una plataforma de cumplimiento.
- El motor es didáctico: se inspira en los puntos de decisión y de aplicación y en la combinación «la denegación prevalece», pero no es XACML, ODRL ni ningún producto.
- Los datos son sintéticos y viajan en el paquete de la aplicación: el simulador no ofrece seguridad real y el candado de evaluación es solo un control pedagógico de aula.

**Preguntas:** `q16-1`, `q16-2`, `q16-3`, `q16-4`, `q16-5`

## Glosario del simulador

Términos nuevos de `src/shared/glossary/dg/` (todos con `modules: ['data-governance']`). Ninguno afirma cumplimiento legal ni anonimización garantizada.

| id | término | inglés | definición | nota | capítulos |
|---|---|---|---|---|---|
| `data-governance` | Gobernanza de datos | Data Governance | Conjunto de responsabilidades, políticas y decisiones que fijan quién puede hacer qué con los datos, para qué finalidad y bajo qué condiciones. Decide; no ejecuta. | En el simulador es una cadena verificable: responsabilidad, política, decisión, obligación aplicada y evidencia. No es una lista de reglas ni certifica cumplimiento. | núcleo en 1 |
| `data-management` | Gestión de datos | Data Management | Conjunto de prácticas y plataformas que ejecutan en la práctica lo que la gobernanza decidió: almacenar, mover, proteger, transformar y entregar los datos. | La gobernanza fija la regla; la gestión la ejecuta. Una política que nadie aplica no protege nada. | núcleo en 1 |
| `policy-decision-point` | Punto de decisión de la política | Policy Decision Point (PDP) | Componente que evalúa una solicitud contra las políticas vigentes y devuelve una decisión: permitir, denegar o permitir con obligaciones. | En el simulador es un motor determinista y didáctico inspirado en este patrón; no es XACML ni ningún producto. | apoyo en 1, 12, 16 |
| `policy-enforcement-point` | Punto de aplicación de la política | Policy Enforcement Point (PEP) | Componente que está en el camino del dato: consulta al punto de decisión, aplica las obligaciones y entrega, o no entrega, el resultado. | Si el punto de aplicación no consulta al de decisión, la política queda declarada pero sin efecto. | apoyo en 1, 13, 14 |
| `default-deny` | Denegación por defecto | Default Deny | Regla de diseño según la cual, si ninguna política concede la solicitud, el resultado es denegar. | Lo que no está permitido de forma expresa no se entrega. Una condición indeterminada tampoco concede. | apoyo en 1, 2, 4, 5, 6, 7, 12, 15, 16 |
| `deny-overrides` | La denegación prevalece | Deny-Overrides | Algoritmo de combinación de decisiones: si alguna regla de denegación aplica a la solicitud, el resultado es denegar aunque otra regla la permita. | Es una de varias formas de combinar reglas. El simulador usa esta y la denegación por defecto. | núcleo en 5; apoyo en 1, 12 |
| `policy-obligation` | Obligación de la política | Policy Obligation | Acción que una decisión de permitir exige cumplir antes de entregar el dato, por ejemplo suprimir grupos pequeños o enmascarar una columna. | Si una obligación no se puede cumplir, el resultado es denegar: no se entrega el dato sin ella. | apoyo en 1, 5, 6, 7, 8, 10, 16 |
| `raci-matrix` | Matriz RACI | RACI Matrix | Tabla que asigna a cada rol, para cada actividad, un papel: Responsable (la hace), Aprobador (responde del resultado), Consultado o Informado. | Una actividad válida tiene un solo Aprobador y al menos un Responsable. La matriz del simulador es un ejemplo ficticio; asigna responsabilidades, no ejecuta controles. | núcleo en 2 |
| `segregation-of-duties` | Separación de funciones | Segregation of Duties | Principio según el cual funciones que se controlan entre sí, como pedir, aprobar y usar un acceso, no recaen en el mismo sujeto. | En el simulador se comprueba con los sujetos de la solicitud. Separar funciones es necesario pero no suficiente: quien aprueba también debe tener el papel de Aprobador. | núcleo en 2 |
| `quasi-identifier` | Cuasi-identificador | Quasi-identifier | Columna que no identifica a una persona por sí sola, pero que combinada con otras puede singularizarla, como una ciudad junto con un rango de edad. | El catálogo lo etiqueta para que se trate con cautela, también en estadísticas. No sustituye un análisis formal de riesgo de reidentificación. | núcleo en 3; apoyo en 4 |
| `classification-drift` | Deriva de clasificación | Classification Drift | Diferencia entre la clasificación vigente de una columna y la clasificación de base con la que se aprobó, que se detecta comparando ambas. | En el simulador la deriva se calcula contra la base de la ejecución. Una reclasificación puede no cambiar el resultado de una solicitud y aun así dejar de activar una regla. | núcleo en 4 |
| `data-policy` | Política de datos | Data Policy | Conjunto versionado de reglas, ordenadas por precedencia, que dicen qué solicitudes sobre los datos se permiten, cuáles se deniegan y con qué obligaciones. | Cada decisión registra con qué versión se tomó. Las políticas del simulador son ficticias y no constituyen asesoría legal. | núcleo en 5; apoyo en 6 |
| `rbac` | Control de acceso basado en roles | RBAC | Modelo de control de acceso en el que los permisos se asignan a roles y un sujeto accede si alguno de sus roles tiene el permiso. | Es simple de administrar, pero no distingue entre dos sujetos con el mismo rol ni considera la finalidad. En el simulador es la lente que solo mira el rol. | núcleo en 6 |
| `abac` | Control de acceso basado en atributos | ABAC | Modelo de control de acceso en el que una regla compara atributos del sujeto, del recurso y de la finalidad para decidir la solicitud. | Permite que dos sujetos del mismo rol reciban resultados distintos. Si falta un atributo, la condición queda indeterminada y no concede. | núcleo en 6 |
| `purpose-limitation` | Limitación de la finalidad | Purpose Limitation | Principio según el cual un dato se usa solo para la finalidad declarada al obtenerlo o para otra compatible con ella. Un permiso sin finalidad compatible no basta. | En el simulador la finalidad es parte de la solicitud: la misma persona y el mismo recurso reciben decisiones distintas según el propósito. La noción de finalidad compatible viene de otros marcos de protección de datos; la Ley 1581 de 2012 (art. 4, lit. b) habla de una finalidad legítima informada al Titular. Analogía pedagógica: no implementa la ley ni afirma cumplimiento de ninguna norma. | núcleo en 7; apoyo en 8, 11 |
| `data-subject` | Titular de los datos | Data Subject | Persona a la que se refieren los datos personales de un registro. | En el simulador los titulares son clientes sintéticos; ninguno corresponde a una persona real. | apoyo en 7 |
| `data-subject-consent` | Consentimiento del titular | Data Subject Consent | Manifestación del titular que consiente un uso de sus datos para una finalidad. Es una base posible para el tratamiento, no la única. | El consentimiento de marketing del simulador es una columna sintética; no modela un régimen legal concreto. La Ley 1581 de 2012 lo llama «autorización» (art. 3, lit. a, y art. 9); en el simulador se dice «permiso» o «concesión de acceso» para el acceso a los datos, que es otra cosa. | núcleo en 7 |
| `small-group-suppression` | Supresión de grupos pequeños | Small-Group Suppression | Obligación que retira de un resultado agregado los grupos con menos titulares que un umbral, para que el agregado no exponga a pocas personas. | Cuenta titulares, no filas. Reduce la exposición de un resultado, pero no anonimiza el dato ni protege la diferencia entre dos resultados. | apoyo en 8, 9 |
| `anonymization` | Anonimización | Anonymization | Transformación tras la cual ya no es razonablemente posible identificar a un titular, ni directamente ni combinando el dato con otra información. | Es un objetivo difícil de demostrar. Enmascarar o seudonimizar no es anonimizar, y el simulador no afirma lograrla. | núcleo en 9 |
| `k-anonymity` | k-anonimato | k-Anonymity | Propiedad de un conjunto de datos en el que cada combinación de cuasi-identificadores describe al menos a k titulares. | El umbral k del simulador cuenta titulares por grupo en cada respuesta. No basta por sí solo: no impide inferir por diferencia entre dos respuestas ni por otros datos. | apoyo en 9 |
| `differencing-attack` | Ataque por diferencia | Differencing Attack | Reconstrucción de un valor individual restando dos resultados agregados que difieren en un solo titular. | Cada resultado puede cumplir el umbral k y aun así su resta aísla a una persona. El simulador la bloquea negando la segunda consulta. | apoyo en 9 |
| `legal-hold` | Conservación justificada | Legal Hold | Orden que obliga a conservar ciertos datos pese a una solicitud de supresión o a un plazo de retención vencido, mientras dure su motivo. | En el simulador el motivo es ficticio. Mientras la conservación rige, la supresión de esas unidades se difiere; al levantarse, se ejecuta. | núcleo en 10 |
| `deferred-deletion` | Supresión diferida | Deferred Deletion | Supresión que se aplaza porque una conservación justificada la frena, y que queda programada para ejecutarse cuando esa conservación se levante. | Mientras tanto el titular queda en cuarentena. Ejecutar una unidad ignorando la conservación es una contradicción que el detector señala. | apoyo en 10 |
| `contract-violation` | Violación de un contrato de datos | Data Contract Violation | Incumplimiento de lo prometido en un contrato de datos: esquema roto, clasificación superada, finalidad distinta de la pactada o nivel de servicio incumplido. | Un contrato no es una política: el motor decide si alguien puede leer, el contrato dice qué se prometió entregar. Los contratos del simulador son ejemplos ficticios. | núcleo en 11 |
| `tamper-evident-log` | Registro a prueba de alteración | Tamper-Evident Log | Registro cuyas entradas están encadenadas: cada una guarda el hash de la anterior, de modo que alterar o quitar una entrada intermedia rompe la cadena y se nota al verificarla (quitar solo las últimas no la rompe). | Hace visible la alteración, no la impide. El hash del simulador es didáctico y no criptográfico, y la cadena no prueba que el registro esté completo: un registro que nunca se escribió no rompe nada. | núcleo en 13 |
| `audit-reconciliation` | Conciliación de auditoría | Audit Reconciliation | Comparación de lo que los puntos de aplicación entregaron realmente con los registros de decisión de la auditoría, para encontrar accesos sin decisión o entregas que la decisión no respalda. | Detecta lo que el registro no cuenta: un registro perdido deja un acceso sin decisión. Verifica el control; no lo sustituye. | núcleo en 13 |
| `policy-exception` | Excepción a la política | Policy Exception | Permiso excepcional con alcance, vigencia y aprobador que suple la ausencia de un permiso sin modificar la política. Vence por sí sola al terminar su vigencia. Las excepciones canónicas no cancelan reglas; el motor permite cancelar denegaciones exceptuables nombradas en `overrides`, nunca las estructurales. | No es un incumplimiento (actuación contraria a la política que ninguna excepción ampara) ni un incidente (la falla de un control). Una prohibición estructural no se exceptúa. | núcleo en 14 |
| `data-incident` | Incidente de datos | Data Incident | Falla de un control o de una práctica de gobierno que produce, o puede producir, un acceso, un uso o una pérdida de evidencia no previstos. Se detecta, se contiene y se recupera. | En el simulador cada incidente tiene activación, efecto observable, detección y recuperación. Un incidente puede causar un incumplimiento, pero no todo incumplimiento nace de un incidente: el incumplimiento es la actuación (acceso, uso, conservación o supresión) contraria a la política sin una excepción que la ampare. | núcleo en 14 |
| `governance-metric` | Indicador de gobernanza de datos | Governance Metric | Medida derivada de la operación de la gobernanza de datos (activos con Owner, decisiones por resultado, cobertura de auditoría) que se interpreta junto con su definición y sus límites. | Es una señal para revisar, no un veredicto. Sin datos para calcularla, vale nulo y debe explicar por qué; un nulo no es un cero. | núcleo en 15 |
| `least-privilege` | Mínimo privilegio | Least Privilege | Principio según el cual cada persona o sistema debe poder hacer solo lo que necesita para su tarea, durante el tiempo que la necesita. | El simulador lo aproxima con cuádruplas (sujeto, activo, operación, finalidad) ejercidas frente a las alcanzables. Es un indicador que depende de la longitud de la ejecución, no una prueba de seguridad. | núcleo en 15 |
| `maturity-model` | Modelo de madurez | Maturity Model | Marco que describe niveles progresivos de capacidad de una práctica, por ejemplo de informal a gestionada y optimizada, para ubicar a una organización y planear su mejora. | Se cita solo como concepto: el simulador no puntúa un nivel ni afirma alineación formal con DAMA-DMBOK, ISO/IEC 38505 ni ningún modelo concreto. | apoyo en 15 |
| `reference-oracle` | Oráculo de referencia | Reference Oracle | Segunda implementación, escrita de forma independiente, que decide las mismas solicitudes que el motor. Si las dos coinciden, la decisión es más creíble; si difieren, una de las dos tiene un defecto. | En el laboratorio se contrasta cada caso con el oráculo y, cuando difieren, la diferencia se muestra en lugar de ocultarse. | núcleo en 16 |
| `differential-testing` | Prueba diferencial | Differential Testing | Técnica que ejecuta la misma entrada en dos implementaciones del mismo comportamiento y compara las salidas para encontrar discrepancias sin conocer la respuesta correcta de antemano. | Una coincidencia no demuestra que ambas sean correctas: pueden compartir el mismo error. Por eso el oráculo no reutiliza el código del motor. | apoyo en 16 |
| `synthetic-workload` | Carga sintética | Synthetic Workload | Conjunto de datos y solicitudes generado por un algoritmo con una semilla, para probar un sistema sin usar datos de personas reales. Con la misma semilla se obtiene siempre la misma carga. | El laboratorio genera titulares, ventas y solicitudes sintéticos; ninguno corresponde a una persona. | apoyo en 16 |
