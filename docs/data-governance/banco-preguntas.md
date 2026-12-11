# Banco de preguntas · Data Governance

Generado desde `content/chapters/*.ts` y `content/questions.ts`. No lo edite a mano: regénerelo con `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts`. Las referencias a variantes que lleva el texto en el código se muestran resueltas con la etiqueta del selector SIN el candado, que es lo que ve el docente.

Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana. Los `leaks` son fragmentos cortos que no pueden aparecer en ninguna superficie bajo el candado.

Total: 69 preguntas (77 claves de elemento).

## Capítulo 1 · Fundamentos de gobernanza

### q1-1

**Objetivo:** Separar la decisión del motor de la aplicación de la obligación en una misma solicitud, ambas como gestión de una política definida por la gobernanza.

**Contexto:** Un analista comercial pide el agregado de ventas por ciudad declarando su finalidad. Entre la solicitud y el resultado hay dos papeles distintos: el motor que decide y el punto de aplicación que ejecuta.

**Pregunta:** En «M01 · Agregado permitido, con supresión», ¿qué decidió la política y qué ejecutó el punto de aplicación antes de entregar?

**Respuesta:** La política decidió «Permitir con obligaciones» (razón principal: rule-permit(P-ANA-AGG)) y declaró 1 obligación: Suprimir grupos con menos de 3 titulares. El punto de aplicación ejecutó suppress-small-groups y entregó 2 filas; 1 grupo no llegó al resultado. Quien decide no es quien ejecuta.

**Por qué:** La gobernanza define, aprueba y versiona la regla, y responde por ella; la gestión (el motor y el punto de aplicación) la cumple. Una política sin un punto de aplicación que la ejecute no protege nada, y un punto de aplicación sin política no sabe qué proteger.

**Cómo comprobarlo:** Abra «M01 · Agregado permitido, con supresión» y recorra las fases: las primeras son la decisión y la cuarta y la quinta, la aplicación. Anote qué produce cada una.

**Errores frecuentes:**

- Creer que la política «filtra» los datos: solo decide y declara la obligación; la aplica el punto de aplicación.
- Creer que permitir significa entregar todo lo pedido.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `PERMIT+O`, `suppress-small-groups`, `Suprimir grupos`

### q1-2

**Objetivo:** Reconocer la finalidad como parte de la solicitud y la denegación por defecto.

**Contexto:** Las dos solicitudes piden el mismo recurso con la misma persona. Solo cambia un dato de la solicitud.

**Pregunta:** ¿Por qué «M02 · Misma persona, otra finalidad: denegada» se deniega si pide lo mismo que «M01 · Agregado permitido, con supresión» y lo pide la misma persona?

**Respuesta:** Cambió la finalidad (marketing-directo). Ninguna de las 19 políticas cubre a ese analista con esa finalidad y, sin una política que lo permita, el motor deniega por defecto. No hay obligaciones ni entrega: no hay nada que ejecutar.

**Por qué:** La finalidad es parte de la solicitud: una misma persona y un mismo recurso reciben decisiones distintas según el propósito declarado. Lo que ninguna política permite expresamente se deniega.

**Cómo comprobarlo:** Abra «M02 · Misma persona, otra finalidad: denegada» y compare su tarjeta de solicitud con la de «M01 · Agregado permitido, con supresión»; después mire cuántas políticas apuntan a cada una.

**Errores frecuentes:**

- Creer que el rol del analista basta para permitir cualquier lectura.
- Creer que una denegación necesita una regla de denegación: aquí no aplicó ninguna regla.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `default-deny`, `denegación por defecto`, `DENY`

### q1-3

**Objetivo:** Distinguir una condición indeterminada de una condición falsa.

**Contexto:** La política que cubre esta lectura exige un atributo del analista. En esta solicitud el atributo no está registrado.

**Pregunta:** En «M21 · Atributo ausente: condición indeterminada» se pide el mismo agregado, pero al analista no le consta el área que exige la política. ¿La política lo permite, lo niega o no puede decidir, y qué hace el motor?

**Respuesta:** La política no puede decidir: su condición es indeterminada porque falta el atributo area. Una condición indeterminada no concede el acceso, así que el motor deniega (razón principal: indeterminate(P-ANA-AGG, area)). No hay obligaciones ni entrega.

**Por qué:** Con tres valores, «no sé» es distinto de «falso»: ambos dejan sin acceso, pero por razones diferentes y con consecuencias distintas para quien corrige el dato que falta.

**Cómo comprobarlo:** Abra «M21 · Atributo ausente: condición indeterminada», lea el estado de la política en la tarjeta de solicitud y después la fase de condición.

**Errores frecuentes:**

- Creer que un atributo ausente equivale a «falso».
- Creer que ante la duda el motor concede.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `indeterminate(area)`, `DENY`

### q1-4

**Objetivo:** Reconocer una política de denegación que prevalece por la finalidad de una columna.

**Contexto:** Entre las columnas pedidas hay una cuya clasificación solo admite ciertas finalidades.

**Pregunta:** En «M03 · Denegación expresa de una columna» el analista pide el correo de los clientes con la finalidad de análisis comercial. ¿Qué política decide y por qué columna?

**Respuesta:** Decide D-FINALIDAD, una política de denegación: el correo es una columna confidencial que solo admite exponerse para marketing-directo, auditoria-cumplimiento y atencion-titular, no para analisis-comercial. La denegación prevalece y el motor deniega (razón principal: rule-deny(D-FINALIDAD, correo)).

**Por qué:** Una política de denegación aplica por la finalidad de la columna y prevalece sobre cualquier permiso: el mismo analista recibe un agregado en otra solicitud, pero no esta columna con esta finalidad.

**Cómo comprobarlo:** Abra «M03 · Denegación expresa de una columna» y compare las columnas pedidas con la política que aplica en la tarjeta de solicitud.

**Errores frecuentes:**

- Creer que un permiso sobre una tabla cubre todas sus columnas.
- Creer que la finalidad solo es una etiqueta y no cambia la decisión.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-deny`, `DENY`

## Capítulo 2 · Roles y matriz RACI

### q2-1

**Objetivo:** Reconocer el patrón correcto: quien aprueba es el Owner y no es quien pidió ni quien custodia.

**Contexto:** El ingeniero pidió una autorización temporal de lectura sobre las capas Bronze y Silver. Otra persona la aprueba. La matriz RACI y la solicitud dicen quién ocupa cada papel.

**Pregunta:** En «G1 · El Owner aprueba el acceso temporal», ¿qué decide el motor y por qué esta aprobación sí cumple el reparto de papeles?

**Respuesta:** El motor decidió «Permitir» (razón principal: rule-permit(P-OWNER-APPROVE)). Aprueba U-OWN, que es el Owner de bronze.clientes, bronze.ventas, silver.clientes y silver.ventas; quien pidió y usará el acceso es U-ENG y custodia U-CUS. Los tres son sujetos distintos.

**Por qué:** Aprobar es una función de gobernanza que corresponde al Owner del activo. Cuando coincide con el papel de la matriz y nadie reúne dos funciones, la política concede la aprobación.

**Cómo comprobarlo:** Abra «G1 · El Owner aprueba el acceso temporal» en la vista «Matriz RACI»: compare quién aprueba con el Owner de los activos y con quien pidió.

**Errores frecuentes:**

- Creer que cualquier rol con conocimiento del dato puede aprobar.
- Creer que aprobar y custodiar son la misma función.

**Evidencia:** `request:card`, `request:policies`, `raci:matrix`, `raci:actors`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `raci:verdict`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-permit`, `Permitir`

### q2-2

**Objetivo:** Identificar la violación de la separación de funciones.

**Contexto:** El ingeniero pide una autorización y la aprueba él mismo. El motivo del acceso no cambia quién debe aprobarlo.

**Pregunta:** En «M08 · Autoaprobación» el ingeniero tiene un motivo legítimo para pedir el acceso. ¿Qué decide el motor y qué razón lo explica?

**Respuesta:** Se deniega (razones: sod-violation(D-SOD) y unauthorized-approver). Pide y aprueba el mismo sujeto, U-ENG, y el Owner de los activos es U-OWN: se rompe la separación de funciones y además aprueba quien no es el Owner.

**Por qué:** Nadie aprueba su propia solicitud. La política lo prohíbe de forma estructural: ni una excepción lo anula, porque no depende de que el motivo sea bueno sino de que el control sea independiente.

**Cómo comprobarlo:** Abra «M08 · Autoaprobación» y compare, en la vista «Matriz RACI», quién pide con quién aprueba y con el Owner del activo.

**Errores frecuentes:**

- Creer que un buen motivo justifica la autoaprobación.
- Creer que la prohibición se levanta con una excepción.

**Evidencia:** `request:card`, `request:policies`, `raci:matrix`, `raci:actors`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `raci:verdict`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `sod-violation`, `unauthorized-approver`

### q2-3

**Objetivo:** Distinguir «sujetos distintos» de «el papel correcto».

**Contexto:** El Steward conoce el significado de los datos y no pidió el acceso. Aun así la política tiene un aprobador designado.

**Pregunta:** En «M27 · Aprueba quien no es el Owner» aprueba el Steward, que no es quien pidió el acceso. ¿Qué decide el motor y por qué?

**Respuesta:** Se deniega (razón principal: unauthorized-approver). Aprueba U-STW, que es el Steward y no el Owner (U-OWN). No se rompe la separación de funciones porque pide U-ENG; falla el papel de quien aprueba.

**Por qué:** La separación de funciones es necesaria pero no suficiente: la política dice quién tiene el papel de Aprobador en la matriz, y solo ese papel concede la autorización.

**Cómo comprobarlo:** Abra «M27 · Aprueba quien no es el Owner», mire quién aprueba y quién es el Owner en la vista «Matriz RACI», y después las razones en el motor.

**Errores frecuentes:**

- Creer que cualquier sujeto distinto del solicitante puede aprobar.
- Creer que el Steward aprueba accesos por conocer los datos.

**Evidencia:** `request:card`, `request:policies`, `raci:matrix`, `raci:actors`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `raci:verdict`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `unauthorized-approver`, `DENY`

### q2-4

**Objetivo:** Ver que el uso autorizado sigue sometido a obligaciones aunque los tres papeles estén bien separados.

**Contexto:** El Owner aprobó la autorización y el ingeniero la usa; el custodio opera la plataforma. Tener permiso no equivale a recibir todo sin protección.

**Pregunta:** En «M09 · Lectura con la autorización aprobada» el ingeniero lee con la autorización que aprobó el Owner. ¿Qué decide el motor y qué hace con las columnas de identificación?

**Respuesta:** El motor decidió «Permitir con obligaciones» (razón principal: rule-permit(P-ENG-TEMP, G1)) con 4 obligaciones: Entregar solo las columnas cliente, nombre, documento, correo, ciudad, rango_edad, segmento; Enmascarar correo (total); Enmascarar documento (total); Enmascarar nombre (total). Aprueba U-OWN, custodia U-CUS y usa U-ENG.

**Por qué:** Separar funciones no sustituye a las obligaciones: el Owner autoriza el acceso y el punto de aplicación entrega el dato protegido; el ingeniero opera la plataforma sin ver identificadores.

**Cómo comprobarlo:** Abra «M09 · Lectura con la autorización aprobada» y recorra las fases del motor: después de la combinación, lea las obligaciones y lo entregado.

**Errores frecuentes:**

- Creer que una autorización aprobada entrega los datos sin protección.
- Creer que la separación de funciones hace innecesarias las obligaciones.

**Evidencia:** `request:card`, `request:policies`, `raci:matrix`, `raci:actors`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `raci:verdict`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `correo (total)`, `PERMIT+O`

## Capítulo 3 · Catálogo y metadatos

### q3-1

**Objetivo:** Distinguir metadatos técnicos, de negocio y operativos y ver que la ficha es útil sin valores.

**Contexto:** La analista consulta el catálogo de un activo con datos personales. El catálogo guarda mucha información sobre el activo además de sus filas.

**Pregunta:** En «M22 · Consulta del catálogo con estadísticas ocultas», el catálogo describe el activo pero no muestra estadísticas. ¿Qué decide el motor y qué tipos de metadatos sí aparecen en la ficha?

**Respuesta:** El motor decidió «Permitir con obligaciones» (razón principal: rule-permit(P-CAT-REST)). La ficha de silver.clientes muestra metadatos técnicos (capa silver, 8 columnas), de negocio (Owner U-OWN, Steward U-STW, Custodian U-CUS) y operativos (calidad aprobada); 0 de 8 columnas muestran estadísticas.

**Por qué:** El catálogo describe cómo es y quién responde de un activo sin entregar sus valores. Es la base para decidir accesos con criterio.

**Cómo comprobarlo:** Abra «M22 · Consulta del catálogo con estadísticas ocultas» en la vista «Catálogo»: lea las tres tarjetas y la columna de estadísticas.

**Errores frecuentes:**

- Creer que el catálogo solo guarda nombres de columnas.
- Creer que sin estadísticas la ficha no sirve para gobernar.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:stats`, `catalog:reveals`, `catalog:drift`, `catalog:predict`, `catalog:observed`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `PERMIT+O`, `columnas muestran`

### q3-2

**Objetivo:** Ver que el catálogo puede publicar estadísticas de columnas poco sensibles.

**Contexto:** La consulta pide la ficha del mismo activo y el catálogo responde con estadísticas para algunas columnas. No todas las columnas pesan igual en riesgo.

**Pregunta:** En «M22b · Estadísticas de columnas poco sensibles» el catálogo sí muestra estadísticas. ¿De qué columnas y por qué es razonable publicarlas?

**Respuesta:** Muestra estadísticas de 3 columnas: ciudad, rango_edad y segmento. El motor decidió «Permitir con obligaciones» (razón principal: rule-permit(P-CAT-REST)). Son columnas de baja clasificación: no son identificadores directos, pero pueden ser cuasi-identificadores (véase la pregunta sobre cuasi-identificadores) y el riesgo de singularizar a un titular por combinación sigue ahí.

**Por qué:** La política admite estadísticas de columnas de baja sensibilidad; el catálogo ayuda a descubrir datos sin exponer los identificadores directos. Que no identifiquen por sí solas no significa que no haya riesgo: combinadas con otras pueden singularizar a un titular.

**Cómo comprobarlo:** Abra «M22b · Estadísticas de columnas poco sensibles» y lea la columna «Estadísticas» junto a la clasificación de cada columna.

**Errores frecuentes:**

- Creer que cualquier estadística es igual de sensible.
- Creer que publicar estadísticas siempre es un riesgo.
- Creer que una columna que no es identificador directo no deja riesgo: puede ser cuasi-identificadora.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:stats`, `catalog:reveals`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `PERMIT`, `baja clasificación`

### q3-3

**Objetivo:** Reconocer que las estadísticas son información: un mínimo pequeño delata un grupo reducido.

**Contexto:** La consulta de catálogo incluye estadísticas de una columna de conteos. La lectura agregada suprime los grupos pequeños, pero el catálogo no pasa por ese filtro.

**Pregunta:** En «M23 · Estadísticas que delatan un grupo pequeño» no se lee ninguna fila, pero las estadísticas del catálogo delatan algo. ¿Qué delatan y por qué?

**Respuesta:** Cuasi-identificador: el catálogo nombra 2 valores distintos (Bogotá, Medellín); combinado con otras columnas puede singularizar a un titular. Estadísticas calculadas solo con grupos que alcanzan el umbral de 3 titulares: el mínimo de n_clientes es 3, así que el catálogo no delata un grupo que la lectura agregada suprime. Estadísticas calculadas solo con grupos que alcanzan el umbral de 3 titulares: el mínimo de n_ventas es 3, así que el catálogo no delata un grupo que la lectura agregada suprime. El motor decidió «Permitir» (razón principal: rule-permit(P-CAT-GOLD)).

**Por qué:** Los metadatos no son neutros: un mínimo o un rango puede singularizar a un grupo. Publicar estadísticas debe pasar por la misma cautela que publicar datos.

**Cómo comprobarlo:** Abra «M23 · Estadísticas que delatan un grupo pequeño» y lea la sección «Lo que revelan las estadísticas».

**Errores frecuentes:**

- Creer que el catálogo no puede filtrar información de los titulares.
- Creer que la supresión de grupos pequeños protege también al catálogo.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:stats`, `catalog:reveals`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `grupo reducido`, `umbral`

### q3-4

**Objetivo:** Reconocer los cuasi-identificadores en los metadatos de negocio.

**Contexto:** La ficha marca algunas columnas con una etiqueta de riesgo que no es identificador directo. Combinadas, permiten singularizar a un titular.

**Pregunta:** ¿Qué columnas de «M22b · Estadísticas de columnas poco sensibles» son cuasi-identificadoras y qué hace que lo sean?

**Respuesta:** Son cuasi-identificadoras ciudad y rango_edad; los identificadores directos son nombre, documento y correo. Por sí solas no identifican, pero combinadas con otras columnas pueden singularizar a un titular.

**Por qué:** Un cuasi-identificador no señala a nadie por sí mismo; el riesgo está en la combinación. Por eso el catálogo lo etiqueta.

**Cómo comprobarlo:** Abra «M22b · Estadísticas de columnas poco sensibles» y lea la tarjeta de metadatos de negocio y la columna «Etiquetas».

**Errores frecuentes:**

- Creer que solo los identificadores directos son un riesgo.
- Creer que un cuasi-identificador identifica solo.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:stats`, `catalog:reveals`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `combinadas con otras`, `identificadores directos son`

## Capítulo 4 · Clasificación de información

### q4-1

**Objetivo:** Ubicar la regla de finalidad como la que vigila las columnas confidenciales.

**Contexto:** La columna de correo está clasificada con un nivel alto. Existe una regla que mira la finalidad cuando la columna alcanza cierto nivel.

**Pregunta:** En «M03 · Lectura de correo antes de la deriva» la analista pide leer la columna de correo con una finalidad comercial. ¿Qué decide el motor y qué regla lo explica?

**Respuesta:** El motor decidió «Denegar»; razones: rule-deny(D-FINALIDAD, correo) y default-deny. La regla de finalidad vigila las columnas desde «Confidencial».

**Por qué:** Algunas reglas solo se activan desde un nivel de clasificación. Con el nivel original, esta lectura queda bajo vigilancia de finalidad.

**Cómo comprobarlo:** Abra «M03 · Lectura de correo antes de la deriva» y mire las razones en el motor y la retícula de clasificación.

**Errores frecuentes:**

- Creer que la finalidad se evalúa igual para todas las columnas.
- Creer que la clasificación no interviene en la decisión.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:observed`, `catalog:stats`, `catalog:reveals`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-deny`, `default-deny`

### q4-2

**Objetivo:** Predecir el efecto de una reclasificación: puede cambiar la razón sin cambiar el resultado.

**Contexto:** La misma petición se repite después de que la columna cambia de nivel. La regla que antes la vigilaba ya no la alcanza.

**Pregunta:** Tras el incidente, la clasificación de correo baja. En «M03 · La misma lectura tras reclasificar», ¿cambia el resultado y qué cambia en la razón?

**Respuesta:** El resultado se mantiene («Denegar»). La razón principal pasa de rule-deny(D-FINALIDAD, correo) a default-deny: la regla de finalidad ya no vigila la columna y la solicitud se deniega porque ningún permiso la concede.

**Por qué:** Reclasificar quita la vigilancia de una regla, pero no concede nada: lo que antes bloqueaba una regla ahora lo bloquea la denegación por defecto. Un cambio de clasificación puede no verse en el resultado y aun así debilitar el control.

**Cómo comprobarlo:** Compare «M03 · Lectura de correo antes de la deriva» con «M03 · La misma lectura tras reclasificar»: primero el resultado, luego la razón principal.

**Errores frecuentes:**

- Creer que si el resultado no cambia, la reclasificación fue inocua.
- Creer que bajar el nivel concede el acceso.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:predict`, `catalog:observed`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `default-deny`, `ya no vigila`

### q4-3

**Objetivo:** Reconocer la deriva comparando la clasificación vigente con la base.

**Contexto:** El incidente cambió la clasificación de una columna que existe en varios activos. La retícula guarda la base y la vigente.

**Pregunta:** ¿Cómo se detecta la deriva de clasificación en «M04 · Otra lectura del mismo activo», cuántas columnas difieren de la base y en cuántos activos aparece cada una?

**Respuesta:** Difiere 1 columna de la base (correo), presente en 3 activos: (crm.clientes.correo: Confidencial a Interno, bronze.clientes.correo: Confidencial a Interno y silver.clientes.correo: Confidencial a Interno). La deriva se calcula comparando la clasificación vigente con la de base.

**Por qué:** La deriva solo se ve si existe una base contra la que comparar. Si la columna aparece en varios activos, la deriva se propaga y debe revisarse en todos.

**Cómo comprobarlo:** Abra «M04 · Otra lectura del mismo activo», pestaña «Retícula de clasificación», y lea el bloque «Deriva de clasificación».

**Errores frecuentes:**

- Creer que la deriva se detecta mirando solo el estado actual.
- Creer que afecta a un único activo.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:drift`, `catalog:observed`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `confidencial a interno`, `presente en`

### q4-4

**Objetivo:** Ver que una excepción acotada solo surte efecto aquí porque la clasificación está degradada, y leerlo como señal de alarma.

**Contexto:** El Owner aprobó una excepción con vigencia y alcance antes de repetir la petición. Una excepción no cambia la clasificación.

**Pregunta:** En «M03 · Con una excepción aprobada por el Owner» el Owner aprueba una excepción. ¿Qué decide el motor y qué límites tiene la excepción?

**Respuesta:** El motor decidió «Permitir con obligaciones» (razón principal: exception-permit(EX-CORREO)) con 2 obligaciones: Entregar solo las columnas cliente, correo; Enmascarar correo (dominio).

**Por qué:** La excepción abre lo estrictamente necesario, para una persona, una finalidad y una ventana, y con obligaciones; no modifica la clasificación. Pero esta excepción no cancela ninguna regla (no declara denegaciones que cancelar): solo funciona porque el incidente 4 degradó la columna a «interno» y D-FINALIDAD ya no la vigila. Es una señal de alarma: lo correcto es restablecer la clasificación, no depender de la excepción.

**Cómo comprobarlo:** Abra «M03 · Con una excepción aprobada por el Owner» y mire en el motor las razones y las obligaciones.

**Errores frecuentes:**

- Creer que una excepción reclasifica la columna.
- Creer que una excepción no tiene límites.
- Creer que la excepción es el camino gobernado para abrir lo que la clasificación cierra: aquí solo funciona porque la clasificación está mal.

**Evidencia:** `request:card`, `request:policies`, `catalog:ficha`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `catalog:observed`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `exception-permit`, `correo (dominio)`

## Capítulo 5 · Políticas y estándares

### q5-1

**Objetivo:** Aplicar «la denegación prevalece».

**Contexto:** La publicación cumple lo que pide un permiso, pero además aplica una prohibición estructural. La política tiene un orden de precedencia.

**Pregunta:** En «M12 · Un permiso y una prohibición estructural» aplican un permiso y una prohibición estructural. ¿Qué decide el motor y por qué el permiso no la supera?

**Respuesta:** El motor decidió «Denegar» (razones: structural-deny(D-GOLD-RESTRINGIDO, correo) y rule-permit(P-PUBLISH-GOLD)). La política v1 ordena 1 · Prohibiciones estructurales (no se exceptúan), 2 · Denegaciones (exceptuables), 3 · Permisos: la prohibición estructural (aquí D-GOLD-RESTRINGIDO) y las denegaciones se evalúan antes de cualquier permiso.

**Por qué:** Cuando una denegación y un permiso aplican, gana la denegación. Es una decisión de seguridad por diseño.

**Cómo comprobarlo:** Abra «M12 · Un permiso y una prohibición estructural» y compare las reglas que apuntan a la solicitud en la política.

**Errores frecuentes:**

- Creer que el permiso más específico gana.
- Creer que el orden de las reglas es irrelevante.

**Evidencia:** `request:card`, `request:policies`, `perm:policy`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `structural-deny`, `DENY`

### q5-2

**Objetivo:** Reconocer la denegación por defecto.

**Contexto:** Ninguna regla de la política concede esta lectura. La política necesita una regla de cierre para el caso en que nadie concede.

**Pregunta:** En «M04 · Sin permiso aplicable» no aplica ninguna regla de permiso. ¿Qué decide el motor y con qué razón?

**Respuesta:** El motor decidió «Denegar» (razón principal: default-deny); 0 reglas apuntan a la solicitud.

**Por qué:** Si nadie concede, se deniega: la denegación por defecto es el cierre de la política y evita accesos por omisión.

**Cómo comprobarlo:** Abra «M04 · Sin permiso aplicable» y mire cuántas reglas apuntan a la solicitud.

**Errores frecuentes:**

- Creer que lo no prohibido está permitido.
- Creer que la falta de regla equivale a un permiso.

**Evidencia:** `request:card`, `request:policies`, `perm:policy`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `default-deny`, `DENY`

### q5-3

**Objetivo:** Entender que una condición indeterminada no concede.

**Contexto:** La regla de permiso depende de un atributo del sujeto, y el sujeto no lo tiene registrado.

**Pregunta:** En «M21 · Condición indeterminada» una regla no se puede evaluar. ¿Qué decide el motor y qué falta?

**Respuesta:** El motor decidió «Denegar» (razones: indeterminate(P-ANA-AGG, area) y default-deny). La regla P-ANA-AGG queda indeterminada por falta de area.

**Por qué:** Cuando falta información, la política no adivina: no concede. Es mejor negar por falta de atributo que conceder por suposición.

**Cómo comprobarlo:** Abra «M21 · Condición indeterminada» y lea el estado de la regla frente a la solicitud y la razón del motor.

**Errores frecuentes:**

- Creer que lo indeterminado se trata como verdadero.
- Creer que el motor completa el atributo faltante.

**Evidencia:** `request:card`, `request:policies`, `perm:policy`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:conditions`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `indeterminate`, `por falta de`

### q5-4

**Objetivo:** Ver que cambiar la versión de la política cambia lo que se entrega.

**Contexto:** La segunda ejecución es idéntica en forma, pero se hace después de que entra en vigor otra versión de la política.

**Pregunta:** Compare «M01 · Lectura agregada bajo la versión 1» con «M01 · La misma lectura bajo la versión 2»: la petición es la misma. ¿Qué cambia al pasar a la versión 2 y por qué?

**Respuesta:** Con la versión v1 se suprimen 1 grupo y con la v2, 3 grupos; filas entregadas: 2 frente a 0. Cambios en la política: P-ANA-AGG (obligaciones: Suprimir grupos con menos de 3 titulares a Suprimir grupos con menos de 5 titulares), P-ANA-AGG-SILVER (obligaciones: Suprimir grupos con menos de 3 titulares a Suprimir grupos con menos de 5 titulares), P-MKT (condición: sin condición a formación en privacidad = sí) y diferenciación (diferenciación: desactivada a activada).

**Por qué:** Las políticas tienen versiones y cada decisión registra con cuál se tomó. Cambiar el estándar cambia la entrega sin tocar la solicitud.

**Cómo comprobarlo:** Abra ambas variantes y compare los grupos suprimidos y las filas entregadas; luego lea el bloque de cambios entre versiones.

**Errores frecuentes:**

- Creer que una nueva versión reescribe decisiones pasadas.
- Creer que la petición es el único factor del resultado.

**Evidencia:** `request:card`, `request:policies`, `perm:policy`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `suprimen`, `Cambios en la política`

## Capítulo 6 · RBAC y ABAC

### q6-1

**Objetivo:** Ver que el rol abre la puerta y la condición decide.

**Contexto:** La analista tiene un rol que aparece en la política y atributos registrados.

**Pregunta:** En «M01 · Analista con atributos completos» la analista lee con su finalidad. ¿Qué decide el motor y qué parte la explica: el rol o las condiciones?

**Respuesta:** El motor decidió «Permitir con obligaciones» (razón principal: rule-permit(P-ANA-AGG)). El rol alcanza el permiso y, además, las condiciones del permiso se cumplen para sus atributos.

**Por qué:** RBAC responde «tu rol tiene el permiso»; ABAC añade «tus atributos y la finalidad cumplen la condición».

**Cómo comprobarlo:** Abra «M01 · Analista con atributos completos» y compare la lente RBAC con la lente ABAC en la matriz.

**Errores frecuentes:**

- Creer que el rol por sí solo concede.
- Creer que los atributos no importan si el rol coincide.

**Evidencia:** `request:card`, `request:policies`, `perm:matrix`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:conditions`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-permit`, `PERMIT+O`

### q6-2

**Objetivo:** Contrastar RBAC y ABAC con dos sujetos del mismo rol.

**Contexto:** Los dos sujetos tienen el mismo rol de analista, pero a uno le falta un atributo de su ficha.

**Pregunta:** «M21 · Mismo rol, atributo sin registrar» es otro sujeto con el mismo rol que en «M01 · Analista con atributos completos». ¿Por qué no recibe lo mismo?

**Respuesta:** El motor decidió «Denegar» (razones: indeterminate(P-ANA-AGG, area) y default-deny) frente a «Permitir con obligaciones» de la otra analista. Comparten rol analista: U-ANA y U-ANX. Con la lente RBAC la celda es igual; con la lente ABAC, a uno le falta un atributo y la condición no se puede evaluar.

**Por qué:** El rol es igual, pero el atributo no está: ABAC no concede por rol cuando la condición es indeterminada.

**Cómo comprobarlo:** Abra «M21 · Mismo rol, atributo sin registrar», compare los atributos de ambos sujetos en la matriz y lea la razón en el motor.

**Errores frecuentes:**

- Creer que el mismo rol garantiza el mismo acceso.
- Creer que el sistema supone el atributo faltante.

**Evidencia:** `request:card`, `request:policies`, `perm:matrix`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:conditions`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `indeterminate`, `default-deny`

### q6-3

**Objetivo:** Reconocer un permiso específico de otro rol y finalidad.

**Contexto:** Un rol distinto tiene una regla propia para una finalidad de verificación.

**Pregunta:** En «M05 · Auditoría con un permiso propio» otro rol lee con una finalidad distinta. ¿Qué decide el motor y qué regla lo concede?

**Respuesta:** El motor decidió «Permitir con obligaciones» (razón principal: rule-permit(P-AUD)) con 3 obligaciones: Enmascarar correo (dominio); Enmascarar documento (ultimos-4); No exportar el resultado.

**Por qué:** Cada rol y finalidad pueden tener su regla; la política se lee regla por regla, no solo por rol.

**Cómo comprobarlo:** Abra «M05 · Auditoría con un permiso propio» y lea la regla que apunta a la solicitud en la política.

**Errores frecuentes:**

- Creer que un único permiso general cubre todos los roles.
- Creer que la finalidad no distingue reglas.

**Evidencia:** `request:card`, `request:policies`, `perm:matrix`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:conditions`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-permit`, `PERMIT+O`

### q6-4

**Objetivo:** Ver que con ABAC decide un atributo del sujeto (aquí, la formación en privacidad) que el rol no recoge.

**Contexto:** La misma petición se repite después de que cambia la versión de la política; el sujeto y su rol no cambian, pero la versión 2 exige un atributo de su ficha.

**Pregunta:** En «Campaña de marketing bajo la versión 2» la campaña de marketing se repite bajo la versión 2, después de haber sido concedida bajo la 1. El rol del consumidor es el mismo. ¿Qué atributo del sujeto decide el resultado y qué enseña?

**Respuesta:** Con la versión v1 el motor decidió «Permitir con obligaciones» (razón principal: rule-permit(P-MKT)); con la v2, «Denegar» (razón principal: condition-false(P-MKT, formacion_privacidad)). El rol es el mismo: lo que cambia el resultado es la condición sobre el atributo del sujeto «formación en privacidad», que la versión 2 exige y que el rol de marketing no garantiza (el sujeto no la tiene).

**Por qué:** El rol agrupa permisos, pero no recoge atributos individuales como la formación en privacidad. ABAC evalúa ese atributo del sujeto además del rol: al exigirlo la política, quien no lo tiene queda fuera aunque conserve el rol.

**Cómo comprobarlo:** Abra «Campaña de marketing bajo la versión 2», mire en la matriz las dos versiones de la misma celda y lea la condición de la regla de marketing y el atributo del sujeto.

**Errores frecuentes:**

- Creer que solo cambiar el rol cambia el acceso.
- Creer que el rol recoge todo lo que la política necesita saber del sujeto.

**Evidencia:** `request:card`, `request:policies`, `perm:matrix`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `perm:conditions`, `perm:outcome`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `condition-false`, `DENY`

## Capítulo 7 · Privacidad y finalidad

### q7-1

**Objetivo:** Reconocer que un permiso sin finalidad compatible se deniega.

**Contexto:** Dos solicitudes de la misma persona sobre el mismo recurso reciben decisiones opuestas. Cambia un solo dato de la solicitud.

**Pregunta:** ¿Por qué «M02 · Misma persona, finalidad incompatible» se deniega si lo pide la misma persona que en «M01 · Finalidad compatible: permitida con obligación» y sobre el mismo recurso?

**Respuesta:** Cambió la finalidad (marketing-directo, frente a analisis-comercial). Ninguna de las 19 políticas admite esa finalidad para ese analista y, sin un permiso con finalidad compatible, el motor deniega por defecto (razón principal: default-deny).

**Por qué:** La finalidad es parte de la solicitud: el permiso se concede para un propósito, no para una persona en abstracto.

**Cómo comprobarlo:** Abra «M02 · Misma persona, finalidad incompatible» y compare su tarjeta de solicitud con la de «M01 · Finalidad compatible: permitida con obligación»; después mire qué políticas apuntan a cada una.

**Errores frecuentes:**

- Creer que el rol del analista basta para cualquier lectura.
- Creer que toda denegación necesita una regla que la prohíba.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `grants:scope`, `grants:evaluations`, `grants:states`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `default-deny`, `denegación por defecto`

### q7-2

**Objetivo:** Entender que la finalidad se compara con la de cada columna pedida.

**Contexto:** La solicitud incluye una columna sensible entre las pedidas. Ningún permiso aplica a esta lectura con esa finalidad.

**Pregunta:** En «M03 · Finalidad no admitida por la columna» el analista pide columnas de la tabla de clientes con una finalidad comercial. ¿Qué compara el motor además de la persona y la tabla?

**Respuesta:** Decide D-FINALIDAD: la columna pedida solo admite ciertas finalidades y analisis-comercial no figura entre ellas. Ningún permiso aplica a la tabla con esta finalidad (el motor también deniega por defecto) y, aunque existiera uno, D-FINALIDAD prevalecería (razón principal: rule-deny(D-FINALIDAD, correo)). No se entrega nada.

**Por qué:** La finalidad se compara con la de cada columna. Una columna que no admite la finalidad de la solicitud basta para negar toda la lectura.

**Cómo comprobarlo:** Abra «M03 · Finalidad no admitida por la columna» y compare las columnas pedidas con la política que aplica en la tarjeta de solicitud.

**Errores frecuentes:**

- Creer que un permiso sobre la tabla cubriría todas sus columnas.
- Creer que se entregan las columnas permitidas y se omite la otra.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `grants:scope`, `grants:evaluations`, `grants:states`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-deny`

### q7-3

**Objetivo:** Distinguir una excepción acotada de una política nueva.

**Contexto:** Una persona aprobó una excepción antes de la lectura. La política publicada sigue siendo la misma.

**Pregunta:** En «M13a · Excepción con alcance y vigencia» se permite una lectura que la política no permitía. ¿Qué acota esa excepción y cambió la política?

**Respuesta:** La decisión fue «Permitir con obligaciones» (razón principal: exception-permit(EX-01)). La excepción EX-01 está acotada a analisis-comercial y a la vigencia entre t = 10 y t = 15, y la aprobó U-OWN. La política no cambió.

**Por qué:** Una excepción tiene aprobador, alcance, finalidad y vigencia, y no modifica la política: cuando vence, la política vuelve a decidir sola.

**Cómo comprobarlo:** Abra «M13a · Excepción con alcance y vigencia» y, en «Autorizaciones», lea el alcance y la vigencia de la excepción.

**Errores frecuentes:**

- Creer que una excepción reescribe la política.
- Creer que una excepción no caduca.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `grants:scope`, `grants:evaluations`, `grants:states`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `exception-permit`

### q7-4

**Objetivo:** Reconocer que una finalidad decidida puede no ser la finalidad usada.

**Contexto:** La solicitud viene del punto de aplicación de una campaña. Se decidió, se entregó y después se usó.

**Pregunta:** En «Incidente 3 · Uso distinto de la finalidad decidida» la decisión se tomó para una finalidad. ¿Qué dice el registro de uso que no dice la decisión?

**Respuesta:** La decisión se tomó para analisis-comercial y el uso registrado fue marketing-directo. La entrega fue «Permitir con obligaciones» y nada en la decisión impide el cambio: hay que contrastar el uso con lo decidido.

**Por qué:** La finalidad se declara al pedir, pero también se cumple al usar. Sin comparar uso y decisión, el cambio de finalidad pasa inadvertido.

**Cómo comprobarlo:** Abra «Incidente 3 · Uso distinto de la finalidad decidida» y compare la finalidad de la solicitud con la que anota el registro de uso.

**Errores frecuentes:**

- Creer que la decisión correcta garantiza el uso correcto.
- Creer que el registro de la decisión basta como evidencia del uso.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `grants:scope`, `grants:evaluations`, `grants:states`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `uso registrado`

## Capítulo 8 · Minimización

### q8-1

**Objetivo:** Ver que la política exige la proyección y que el punto de aplicación la ejecuta.

**Contexto:** La solicitud pide toda la tabla con una finalidad analítica que no necesita los datos de contacto ni el documento.

**Pregunta:** En «M24 · Pedir todo y recibir lo necesario» el científico de datos pide todas las columnas de clientes. ¿Cuántas recibe y qué columnas quedan fuera?

**Respuesta:** Recibe 4 columnas (cliente, ciudad, rango_edad y segmento); quedan fuera 4 columnas (nombre, documento, correo y consentimiento_marketing). La decisión fue «Permitir con obligaciones» (razón principal: rule-permit(P-SCI)) y la proyección la ejecutó el punto de aplicación.

**Por qué:** Quien pide todo recibe solo lo que su finalidad necesita: la política declara el mínimo y el punto de aplicación lo cumple antes de entregar.

**Cómo comprobarlo:** Abra «M24 · Pedir todo y recibir lo necesario» y compare, en «Comparador», las columnas pedidas con las entregadas.

**Errores frecuentes:**

- Creer que se entrega todo lo pedido y luego se oculta en pantalla.
- Creer que la política recorta las columnas por sí misma.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `project-only`, `PERMIT+O`

### q8-2

**Objetivo:** Distinguir una columna recortada de una columna transformada.

**Contexto:** La proyección deja pocas columnas. Una de ellas identifica al titular y la finalidad no necesita saber quién es.

**Pregunta:** En «M24 · Pedir todo y recibir lo necesario», de las columnas que sí llegan, ¿alguna llega transformada en lugar de en claro?

**Respuesta:** Sí: cliente (seudónimo con clave). Se transformaron 8 celdas con seudónimo; el resto de las columnas entregadas llegan en claro.

**Por qué:** Minimizar combina dos gestos: recortar lo que no se necesita y transformar lo que se necesita pero no hace falta identificar.

**Cómo comprobarlo:** Abra «M24 · Pedir todo y recibir lo necesario» y mire, en «Comparador», el tratamiento de cada columna entregada.

**Errores frecuentes:**

- Creer que lo que llega tiene que estar todo en claro.
- Creer que un seudónimo es anonimización.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `pseudonymize`

### q8-3

**Objetivo:** Entender que a veces minimizar es negar.

**Contexto:** En una solicitud hay una política que permite una lectura con proyección; en la otra, la columna pedida no admite la finalidad.

**Pregunta:** «M03 · Una columna que la finalidad no necesita» y «M24 · Pedir todo y recibir lo necesario» piden más de lo que la finalidad necesita. ¿Por qué una recibe datos y la otra no?

**Respuesta:** M24 se permite con una proyección obligatoria (Permitir con obligaciones) y se entregan 8 filas. M03 se deniega (razón principal: rule-deny(D-FINALIDAD, correo)) y no se entrega nada: la columna pedida no admite la finalidad, y no hay proyección que la salve.

**Por qué:** Cuando se puede recortar, se recorta; cuando lo pedido es la propia columna que la finalidad no admite, se niega.

**Cómo comprobarlo:** Abra las dos y compare la política que aplica en cada tarjeta de solicitud.

**Errores frecuentes:**

- Creer que siempre se puede entregar «lo permitido» y omitir el resto.
- Creer que denegar es lo contrario de minimizar.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-deny`

### q8-4

**Objetivo:** Ver que sin permiso no hay proyección posible.

**Contexto:** La solicitud pide filas con identificador, ciudad y segmento. Ninguna política concede esa lectura.

**Pregunta:** En «M04 · Filas de clientes sin regla que las permita» se piden las filas de clientes con una finalidad comercial. ¿Por qué no se entrega ni siquiera una proyección mínima?

**Respuesta:** Ninguna de las 19 políticas permite esa lectura; el motor deniega por defecto (razón principal: default-deny) y no se entrega nada. Minimizar presupone que algo se permite: una proyección mínima de algo prohibido sigue estando prohibida.

**Por qué:** La minimización opera sobre lo permitido. Si la política no permite la lectura, no hay mínimo que entregar.

**Cómo comprobarlo:** Abra «M04 · Filas de clientes sin regla que las permita» y mire qué políticas apuntan a la solicitud.

**Errores frecuentes:**

- Creer que se entrega «lo menos posible» aunque no haya permiso.
- Creer que la denegación por defecto necesita una regla explícita.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `default-deny`, `denegación por defecto`

## Capítulo 9 · Enmascaramiento, anonimización y seudonimización

### q9-1

**Objetivo:** Reconocer que enmascarar no es anonimizar.

**Contexto:** Dos columnas llegan con parte de su valor oculto. Otras columnas de la misma fila llegan en claro.

**Pregunta:** En «M05 · Enmascarar para auditoría» el auditor recibe documento y correo enmascarados. ¿Se puede distinguir a un titular de otro solo con lo que recibe?

**Respuesta:** Sí: «documento» pasa de 8 valores originales a 8 valores protegidos distintos y «correo» pasa de 8 valores originales a 1 valor protegido distinto; además cliente y ciudad siguen en claro. La máscara oculta parte del valor, pero cada titular sigue siendo distinguible.

**Por qué:** Enmascarar reduce lo que se ve de un campo, no el vínculo entre filas y personas. Anonimizar exigiría que nadie pudiera ser reidentificado.

**Cómo comprobarlo:** Abra «M05 · Enmascarar para auditoría» y cuente, en «Comparador», los valores distintos antes y después de la máscara.

**Errores frecuentes:**

- Creer que un campo enmascarado hace anónimo al titular.
- Creer que lo que queda en claro no importa.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `*****`, `***@`

### q9-2

**Objetivo:** Entender el límite de la seudonimización.

**Contexto:** El científico de datos recibe un valor que ya no es el identificador original, pero sigue siendo el mismo para el mismo cliente.

**Pregunta:** En «M24 · Seudónimo en lugar del identificador» el identificador del cliente llega como seudónimo. ¿Qué lo protege y qué pasaría si se calculara sin clave?

**Respuesta:** Lo protege la clave: un diccionario de 8 candidatos revierte, sin conocer la clave, 0 de 8 seudónimos; si el seudónimo se calculara sin clave revertiría 8. Y aun con clave, quien la tenga vuelve al titular: seudonimizar no es anonimizar.

**Por qué:** Un seudónimo solo es tan fuerte como la clave que lo genera. Sin clave, un diccionario de identificadores posibles lo revierte.

**Cómo comprobarlo:** Abra «M24 · Seudónimo en lugar del identificador» y, en «Comparador», lea la prueba de diccionario del seudónimo.

**Errores frecuentes:**

- Creer que cualquier seudónimo es irreversible.
- Creer que el seudónimo anonimiza.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `pseudonymize`

### q9-3

**Objetivo:** Ver que el umbral k protege cada respuesta, no la diferencia entre dos.

**Contexto:** El analista pide dos totales de ventas: uno de todos los clientes y otro que excluye una ciudad. Ambos son válidos por separado.

**Pregunta:** «M19 · Primera de dos consultas permitidas» y su pareja cumplen el umbral k cada una. ¿Qué se obtiene al restar los dos totales?

**Respuesta:** Restar 2.610.000 y 2.010.000 da 600.000, el importe del titular C07. Cada respuesta cumple k y aun así la diferencia aísla a una persona.

**Por qué:** El umbral k cuenta titulares en cada respuesta. No ve la relación entre dos respuestas que difieren en un solo titular.

**Cómo comprobarlo:** Abra «M19 · Primera de dos consultas permitidas» y, en «Comparador», lea la reconstrucción por diferencia.

**Errores frecuentes:**

- Creer que si cada consulta es válida, el conjunto también lo es.
- Creer que suprimir grupos pequeños impide la inferencia.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `C07`

### q9-4

**Objetivo:** Reconocer el control de diferenciación y su costo.

**Contexto:** La política vigente reconoce que dos consultas permitidas se pueden combinar. La segunda coincide con la primera salvo un titular.

**Pregunta:** En «M19 · La segunda consulta, bloqueada por diferenciación» la segunda consulta del par se deniega aunque por sí sola sería válida. ¿Qué evita esa denegación y qué cuesta?

**Respuesta:** Se deniega (razón principal: differencing-blocked): sin la segunda consulta no hay resta y no se aísla a ningún titular. El costo es negar una consulta que por sí sola cumpliría la política; quien la necesita debe justificarla de otra forma.

**Por qué:** Un control contra la diferenciación sacrifica consultas válidas para cortar la reconstrucción. No elimina el riesgo: lo traslada a lo que se decide permitir.

**Cómo comprobarlo:** Abra «M19 · La segunda consulta, bloqueada por diferenciación» y compare su razón principal con la de la consulta equivalente en la política anterior.

**Errores frecuentes:**

- Creer que bloquear la segunda consulta es un error de la política.
- Creer que se puede resolver sin costo.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `differencing-blocked`

### q9-5

**Objetivo:** Ver que el uso se hace sobre el valor protegido.

**Contexto:** La columna de orden llega con todos sus valores iguales. El orden de las filas, sin embargo, se define.

**Pregunta:** En «M25 · Ordenar por una columna enmascarada» el auditor pide los clientes ordenados por una columna que recibe enmascarada. ¿Con qué valor se ordena?

**Respuesta:** Con el valor protegido: la columna de orden tiene 1 valor distinto frente a 8 originales, así que el orden real no se revela y, con empates, manda el orden de origen. Es un uso del valor protegido, no del original.

**Por qué:** El punto de aplicación calcula con lo que entrega: enmascarar una columna también cambia lo que se puede hacer con ella.

**Cómo comprobarlo:** Abra «M25 · Ordenar por una columna enmascarada» y, en «Comparador», lea la prueba del orden.

**Errores frecuentes:**

- Creer que ordenar por una columna enmascarada revela su orden original.
- Creer que el orden se calcula antes de enmascarar.

**Evidencia:** `request:card`, `request:policies`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `comparator:view`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `***@correo.test`

## Capítulo 10 · Ciclo de vida y retención

### q10-1

**Objetivo:** Ver que una conservación justificada divide la supresión en unidades.

**Contexto:** La solicitud pide suprimir todos los datos del titular. Una conservación cubre parte de ellos.

**Pregunta:** En «M14 · Supresión frenada por una conservación» la supresión del titular se pide en un instante y se completa en otro. ¿Qué se ejecuta de inmediato y qué se aplaza?

**Respuesta:** En el primer instante se ejecutan 3 unidades y se difieren 6 unidades, que la conservación H-01 frena. Al levantarse en t = 30, el ciclo de vida ejecuta las 6 diferidas (9 en total).

**Por qué:** Suprimir se divide en unidades. Lo que una conservación cubre se difiere hasta que ella se levante; lo demás se ejecuta.

**Cómo comprobarlo:** Abra «M14 · Supresión frenada por una conservación» y recorra, en «Ciclo de vida», la matriz de unidades de un instante al siguiente.

**Errores frecuentes:**

- Creer que la supresión es un solo acto.
- Creer que una conservación cancela la supresión en lugar de aplazarla.

**Evidencia:** `request:card`, `lifecycle:hold`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `lifecycle:units`, `lifecycle:timeline`, `lifecycle:quarantine`, `lifecycle:retention`, `lifecycle:detector`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `H-01 lo frena`

### q10-2

**Objetivo:** Reconocer la cuarentena como residuo declarado.

**Contexto:** La supresión de algunos datos está pendiente. Otros analistas siguen leyendo el activo con finalidades analíticas.

**Pregunta:** Mientras la supresión de «M14 · Supresión frenada por una conservación» está frenada, ¿qué ocurre con el titular en las lecturas analíticas?

**Respuesta:** El titular queda en cuarentena (C05) y sale de las lecturas con finalidades analíticas hasta que se completa la supresión. Sus datos conservados siguen siendo personales: es un residuo que se declara.

**Por qué:** La cuarentena evita que datos con supresión pendiente alimenten análisis, pero no los elimina: es una medida de contención, no una supresión.

**Cómo comprobarlo:** Abra «M14 · Supresión frenada por una conservación» y lea, en «Ciclo de vida», la cuarentena en cada instante.

**Errores frecuentes:**

- Creer que lo diferido deja de existir.
- Creer que el titular desaparece de todas las lecturas.

**Evidencia:** `request:card`, `lifecycle:hold`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `lifecycle:units`, `lifecycle:timeline`, `lifecycle:quarantine`, `lifecycle:retention`, `lifecycle:detector`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `En cuarentena:`

### q10-3

**Objetivo:** Leer el detector del incidente 7.

**Contexto:** La regla de retención da un plazo después de la baja. El ciclo de vida se ejecuta un instante después de ese plazo.

**Pregunta:** En «Incidente 7 · Retención excedida» un titular se da de baja y el ciclo de vida no se ejecuta a tiempo. ¿Cuántos registros incumplen el plazo y con cuánto retraso?

**Respuesta:** 3 registros (C08 en crm.clientes, C08 en bronze.clientes y C08 en silver.clientes), con 1 instante de retraso. El detector marca 3 registros fuera de retención.

**Por qué:** La retención es un plazo que corre desde la baja. Si el ciclo de vida se ejecuta después, los datos se conservaron más de lo debido, y eso también es un incidente.

**Cómo comprobarlo:** Abra «Incidente 7 · Retención excedida» y lea, en «Ciclo de vida», el detector de retención.

**Errores frecuentes:**

- Creer que conservar de más es inocuo.
- Creer que el detector evita el retraso.

**Evidencia:** `request:card`, `lifecycle:hold`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `lifecycle:units`, `lifecycle:timeline`, `lifecycle:quarantine`, `lifecycle:retention`, `lifecycle:detector`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `Registros fuera`

### q10-4

**Objetivo:** Leer el detector del incidente 8.

**Contexto:** La supresión se ejecutó en el primer instante, sobre todas las unidades del titular, aunque una conservación las cubría.

**Pregunta:** En «Incidente 8 · Eliminación indebida» la supresión se ejecuta ignorando la conservación. ¿Qué encuentra el detector que el flujo sano de «M14 · Supresión frenada por una conservación» no tiene?

**Respuesta:** 6 contradicciones: unidades suprimidas y conservadas a la vez (se ejecutaron en t = 20, 6 eventos con la conservación ignorada). En M14 sano, 0 contradicciones.

**Por qué:** Una unidad no puede estar suprimida y conservada a la vez. El detector contrasta lo ejecutado con lo conservado, pero no deshace la supresión: lo suprimido se recupera restaurándolo desde la copia de conservación.

**Cómo comprobarlo:** Abra «Incidente 8 · Eliminación indebida» y compare, en «Ciclo de vida», sus unidades con las de «M14 · Supresión frenada por una conservación».

**Errores frecuentes:**

- Creer que el detector deshace la supresión.
- Creer que basta con anotar la conservación sin respetarla.

**Evidencia:** `request:card`, `lifecycle:hold`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `lifecycle:units`, `lifecycle:timeline`, `lifecycle:quarantine`, `lifecycle:retention`, `lifecycle:detector`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `IGNORANDO`

## Capítulo 11 · Contratos y responsabilidades

### q11-1

**Objetivo:** Reconocer qué significa cumplir un contrato.

**Contexto:** El productor entrega un agregado al consumidor. El contrato fija esquema, clasificación, finalidad y frescura.

**Pregunta:** En «Contrato cumplido», ¿el productor cumple lo prometido en las cuatro dimensiones del contrato?

**Respuesta:** Sí: 4 columnas coinciden en nombre y tipo, ninguna supera la clasificación máxima, la finalidad figura en el contrato y la edad (2) no supera el máximo (7). 0 infracciones.

**Por qué:** Cumplir un contrato es coincidir en esquema, clasificación, finalidad y frescura. Es una condición distinta de la decisión de acceso.

**Cómo comprobarlo:** Abra «Contrato cumplido» y compare, en «Contrato», lo prometido con lo entregado en cada dimensión.

**Errores frecuentes:**

- Creer que cumplir el contrato prueba que los datos son correctos.
- Creer que basta una de las cuatro dimensiones.

**Evidencia:** `request:card`, `contract:terms`, `contract:delivery`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `contract:verdict`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `La entrega cumple el contrato`

### q11-2

**Objetivo:** Ver que el contrato se viola aunque la decisión de acceso sea correcta.

**Contexto:** La campaña de marketing recibe un agregado que el contrato destinaba al análisis comercial.

**Pregunta:** En «Finalidad distinta de la pactada» la lectura se decidió con una finalidad y el contrato se entregó para otra. ¿Qué dimensión se viola y quién responde?

**Respuesta:** Se viola finalidad: la entrega se usa para marketing-directo, que no figura entre analisis-comercial. El responsable del contrato es U-OWN, pero la desviación de finalidad es del consumidor (campana-marketing). La decisión de acceso fue «Permitir con obligaciones» y nada la contradijo: el contrato y la política son controles distintos.

**Por qué:** El contrato obliga a las dos partes y compromete el uso, no solo la lectura. La desviación de finalidad es del consumidor, que usó la entrega para otra finalidad; el contrato tiene además un responsable asignado.

**Cómo comprobarlo:** Abra «Finalidad distinta de la pactada» y compare, en «Contrato», las finalidades pactadas con la de la entrega.

**Errores frecuentes:**

- Creer que una decisión de acceso correcta implica una entrega conforme.
- Creer que el contrato solo obliga al productor: el consumidor también se obliga a respetar las finalidades pactadas.

**Evidencia:** `request:card`, `contract:terms`, `contract:delivery`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `contract:verdict`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `no figura en el contrato`, `La finalidad de la entrega`

### q11-3

**Objetivo:** Reconocer la ruptura del esquema.

**Contexto:** El productor entrega columnas para un modelo analítico. Entre lo prometido y lo entregado hay una diferencia.

**Pregunta:** En «Esquema distinto del prometido» nadie violó ninguna política y aun así el contrato falla. ¿Qué cambió en lo entregado?

**Respuesta:** Fallan 2 columnas: segmento (falta) y puntaje (cambió de tipo). La decisión de acceso fue «Permitir con obligaciones»: el esquema roto no se ve en la política.

**Por qué:** Un cambio de esquema rompe al consumidor aunque la política permita la lectura. Es una violación del contrato, no del acceso.

**Cómo comprobarlo:** Abra «Esquema distinto del prometido» y busque, en la tabla del esquema, las filas que no coinciden.

**Errores frecuentes:**

- Creer que solo una política puede ser incumplida.
- Creer que añadir columnas no rompe nada.

**Evidencia:** `request:card`, `contract:terms`, `contract:delivery`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `contract:verdict`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `Falta la columna`, `Cambió el tipo`

### q11-4

**Objetivo:** Ver que el contrato compromete la frescura.

**Contexto:** El contrato promete datos con una edad máxima. La entrega usa datos de otro instante.

**Pregunta:** En «Nivel de servicio incumplido» los datos llegan, pero el contrato falla. ¿Cuánto se pasó la edad de lo prometido?

**Respuesta:** La edad es 9 y el máximo prometido, 1: se pasó por 8 instantes. Responde U-STW.

**Por qué:** El nivel de servicio también es una promesa: un dato viejo entregado a tiempo sigue incumpliendo el contrato.

**Cómo comprobarlo:** Abra «Nivel de servicio incumplido» y compare, en «Contrato», la edad de los datos con la frescura prometida.

**Errores frecuentes:**

- Creer que entregar es cumplir.
- Creer que la frescura solo importa para datos en tiempo real.

**Evidencia:** `request:card`, `contract:terms`, `contract:delivery`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `contract:verdict`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `más viejos de lo prometido`

## Capítulo 12 · Calidad como control

### q12-1

**Objetivo:** Reconocer la puerta de calidad como una condición del permiso de publicar.

**Contexto:** La política de publicación en Gold da el permiso al ingeniero solo si se cumple una condición sobre el activo de origen.

**Pregunta:** En «M28 · Calidad rechazada: la puerta cierra» el ingeniero tiene el rol que publica en Gold y pide publicar desde silver.ventas. ¿Qué decide el motor y por qué?

**Respuesta:** El motor decide «Denegar» (razón principal: condition-false(P-PUBLISH-GOLD)). La puerta falla: la política exige calidad «aprobada» en silver.ventas y vale «rechazada». La condición es falsa, la política no aplica y, sin otra que lo permita, se deniega por defecto.

**Por qué:** La calidad es una condición del permiso, no un permiso. Cuando la condición falla, el permiso no existe y la denegación por defecto cierra la publicación.

**Cómo comprobarlo:** Abra «M28 · Calidad rechazada: la puerta cierra», lea la calidad de silver.ventas en el panel de Indicadores y compárela con lo que exige la política.

**Errores frecuentes:**

- Creer que el ingeniero necesita otro rol: tiene el que publica, falla la condición del activo.
- Creer que la puerta decide por sí sola: la decisión la toma el motor con la política.

**Evidencia:** `request:card`, `request:policies`, `quality:assets`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `quality:gate`, `indicators:requests`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `condition-false`, `La condición falla`, `DENY`

### q12-2

**Objetivo:** Aislar la calidad del origen como lo único que cambia entre las dos decisiones.

**Contexto:** Las dos solicitudes comparten sujeto, recurso, operación y finalidad; solo se separan por el instante en que se piden.

**Pregunta:** Compare «M28 · Calidad rechazada: la puerta cierra» con «M28 · Calidad aprobada: la puerta abre»: es la misma publicación del mismo ingeniero. ¿Qué dato cambió y qué decide el motor en la segunda?

**Respuesta:** Cambió la calidad de silver.ventas: de «rechazada» a «aprobada». Con la condición cumplida la política de publicación aplica y el motor decide «Permitir» (razón principal: rule-permit(P-PUBLISH-GOLD)).

**Por qué:** Una decisión depende del contexto que lee: el mismo sujeto, el mismo recurso y la misma finalidad dan decisiones distintas cuando cambia un dato del activo.

**Cómo comprobarlo:** Alterne entre «M28 · Calidad rechazada: la puerta cierra» y «M28 · Calidad aprobada: la puerta abre»: mire la calidad de silver.ventas en cada instante y la decisión de la tarjeta.

**Errores frecuentes:**

- Creer que cambió el rol del ingeniero o su finalidad: no cambiaron.
- Creer que la decisión anterior se «corrige» sola: son dos solicitudes distintas con su propio registro.

**Evidencia:** `request:card`, `request:policies`, `quality:assets`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `quality:gate`, `indicators:requests`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-permit`, `Permitir`, `condition-false`

### q12-3

**Objetivo:** Entender que pasar la puerta de calidad no basta para publicar.

**Contexto:** El activo de origen cumple lo que exige la política de publicación. La solicitud, sin embargo, publica una columna de otro tipo.

**Pregunta:** «M12 · Calidad aprobada, publicación prohibida» publica la columna de correos de silver.clientes en Gold y el origen tiene calidad aprobada. ¿Qué decide el motor y qué razón principal deja?

**Respuesta:** El motor decide «Denegar» (razón principal: structural-deny(D-GOLD-RESTRINGIDO, correo); razones: structural-deny y rule-permit). La política de publicación sí aplica (calidad aprobada), pero una prohibición estructural sobre columnas confidenciales prevalece.

**Por qué:** La calidad es necesaria para publicar, no suficiente. La denegación prevalece sobre el permiso y una prohibición estructural no se exceptúa: ninguna calidad la levanta.

**Cómo comprobarlo:** Abra «M12 · Calidad aprobada, publicación prohibida» y mire la política que aplica a la solicitud y qué ocurre cuando una denegación estructural y un permiso aplican a la vez.

**Errores frecuentes:**

- Creer que con calidad aprobada se puede publicar cualquier columna.
- Creer que una excepción podría levantar la prohibición estructural: no se puede.

**Evidencia:** `request:card`, `request:policies`, `quality:assets`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `indicators:requests`, `indicators:catalog`, `indicators:authorizations`, `indicators:lifecycle`, `indicators:privilege`, `indicators:maturity`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `structural-deny`, `DENY`

### q12-4

**Objetivo:** Distinguir la calidad técnica de la adecuación al propósito.

**Contexto:** El mismo activo puede servir a una finalidad y no a otra, aunque su calidad técnica no cambie.

**Pregunta:** gold.ventas_ciudad tiene calidad técnica aprobada y alimenta un tablero. En «M02 · Dato con calidad, finalidad inadecuada» se pide con otra finalidad. ¿Qué dice la adecuación al propósito y qué criterio no se cumple?

**Respuesta:** gold.ventas_ciudad con la finalidad marketing-directo: no apto. Cumple calidad técnica, pero falla granularidad por titular y consentimiento disponible. Además, el motor decide «Denegar» (razón principal: default-deny): la política y la adecuación son preguntas distintas.

**Por qué:** La calidad técnica solo dice que el dato está bien hecho; la adecuación dice si sirve para el propósito. Un agregado ya no sabe de quién es cada fila, así que no sirve para actuar sobre una persona.

**Cómo comprobarlo:** Abra «M02 · Dato con calidad, finalidad inadecuada», vaya al panel de Indicadores y recorra la matriz de adecuación con las flechas hasta la celda de esa finalidad.

**Errores frecuentes:**

- Creer que calidad aprobada equivale a apto para todo uso.
- Creer que la matriz de adecuación es una política que el motor aplica: es un ejemplo declarativo.

**Evidencia:** `request:card`, `request:policies`, `quality:assets`

**Oculta bajo el candado:** `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `quality:fitness`, `indicators:requests`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `no apto`, `Granularidad por titular`, `default-deny`

## Capítulo 13 · Linaje y auditoría

### q13-1

**Objetivo:** Entender qué garantiza una cadena de hash y qué no.

**Contexto:** Cada registro guarda el hash del anterior; la verificación recorre la cadena comprobando esos vínculos.

**Pregunta:** En «M01 · Cadena íntegra tras la recuperación», ¿la cadena final se verifica y qué prueba exactamente esa verificación?

**Respuesta:** La cadena final tiene 4 registros y se verifica íntegra. Prueba que ninguna entrada fue alterada ni quitada del medio; no prueba que estén todos los registros que debieron escribirse.

**Por qué:** Un registro a prueba de alteración hace visible la modificación, no garantiza completitud: para eso hay otros controles.

**Cómo comprobarlo:** Abra «M01 · Cadena íntegra tras la recuperación» y lea la integridad y el número de registros de la cadena final.

**Errores frecuentes:**

- Creer que cadena válida significa registro completo.
- Creer que la cadena impide alterar: solo lo hace visible.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `estén todos los registros`

### q13-2

**Objetivo:** Detectar una evidencia perdida con la numeración propia del PEP y la conciliación.

**Contexto:** El PEP numera sus registros; el incidente 10 descarta cada segundo registro y la recuperación llega en t = 3.

**Pregunta:** En «M03 · Registro perdido y recuperado (incidente 10)» el PEP perdió registros en silencio. ¿Qué huecos de pepSeq y qué hallazgos de conciliación había al detectarlo?

**Respuesta:** Al detectar, faltaba pepSeq 2 y la conciliación informaba 2 hallazgos (M03 y M05). Tras la recuperación: 0 huecos y 0 hallazgos.

**Por qué:** Los huecos de pepSeq y la conciliación son controles independientes de la cadena y se complementan.

**Cómo comprobarlo:** Abra «M03 · Registro perdido y recuperado (incidente 10)» y mire el estado al detectar: huecos de pepSeq, conciliación y accesos del PEP.

**Errores frecuentes:**

- Creer que la cadena habría delatado la pérdida: seguía íntegra.
- Creer que la recuperación borra el rastro del incidente: queda en el registro de incidentes.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `no-decision`

### q13-3

**Objetivo:** Reconocer los límites de los huecos de numeración.

**Contexto:** Un hueco se ve solo cuando existe un registro posterior con número mayor.

**Pregunta:** En «M05 · Hueco que solo la conciliación ve» el último registro del PEP se perdió. ¿Por qué no hay hueco visible en pepSeq y qué control lo encuentra?

**Respuesta:** Al detectar, 1 hueco de pepSeq y 2 hallazgos de conciliación. Un registro final perdido no deja número faltante entre otros; la conciliación sí lo ve porque compara lo entregado con lo registrado: Permitir con obligaciones, rule-permit(P-AUD).

**Por qué:** Cada control cubre lo que el otro no ve: la numeración detecta pérdidas internas, la conciliación detecta accesos sin decisión incluso al final.

**Cómo comprobarlo:** Abra «M05 · Hueco que solo la conciliación ve», compare los huecos y la conciliación al detectar.

**Errores frecuentes:**

- Creer que la numeración de pepSeq detecta toda pérdida.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `rule-permit(P-AUD)`

### q13-4

**Objetivo:** Comprobar que el registro basta para reproducir la decisión sin guardar literales.

**Contexto:** El registro guarda la forma de la solicitud, el hash de la política y el digest del contexto.

**Pregunta:** En «M16 · Reevaluar con lo guardado reproduce la decisión», ¿reevaluar con lo guardado en el registro reproduce la decisión, y qué no guarda el registro?

**Respuesta:** Reevaluar reproduce la decisión (Denegar, indirect-use(D-USO-INDIRECTO, documento, filter)). El registro guarda la forma de la solicitud (qué columnas y operaciones), no los literales de los filtros.

**Por qué:** Decisiones reproducibles con datos mínimos: mismo contexto, misma política, misma decisión.

**Cómo comprobarlo:** Abra «M16 · Reevaluar con lo guardado reproduce la decisión», pulse reevaluar y compare ambos resultados.

**Errores frecuentes:**

- Creer que el registro guarda los valores de los filtros.
- Creer que reevaluar cambia la decisión original: no la toca.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `indirect-use`

### q13-5

**Objetivo:** Entender cómo se recupera una evidencia perdida sin reescribir el pasado.

**Contexto:** La recuperación no reescribe la cadena: añade lo perdido.

**Pregunta:** Tras la recuperación del incidente 10, ¿dónde quedan los registros reprocesados y qué conserva cada uno?

**Respuesta:** Los registros reprocesados son AUD-002 y AUD-003: van al final de la cadena y conservan su pepSeq original, así los huecos se cierran sin tocar lo anterior.

**Por qué:** Se repara añadiendo, no modificando: la cadena sigue válida y la numeración propia queda completa.

**Cómo comprobarlo:** Abra «M03 · Registro perdido y recuperado (incidente 10)» y mire la cadena final: posición de los registros reprocesados y su pepSeq.

**Errores frecuentes:**

- Creer que se reescribe la cadena para insertar lo perdido en su lugar.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `ocupan los huecos`

## Capítulo 14 · Incidentes y excepciones

### q14-1

**Objetivo:** Reconocer la excepción a la política como respaldo de un acceso.

**Contexto:** No hay un permiso general para este acceso, pero hay una excepción aprobada.

**Pregunta:** En «M13 · Excepción vigente y dentro de su alcance» se permite el acceso. ¿Qué lo respalda, y por qué no es un incumplimiento?

**Respuesta:** El motor decide «Permitir con obligaciones» (exception-permit(EX-01)). Lo respalda EX-01 (aprobada por U-OWN, vigencia [10, 15)): tiene alcance, vigencia y aprobador, y el acceso queda dentro de ellos.

**Por qué:** Una excepción a la política es un permiso excepcional y explícito: el acceso está respaldado, así que no es un incumplimiento.

**Cómo comprobarlo:** Abra «M13 · Excepción vigente y dentro de su alcance» y mire la excepción aprobada: aprobador, alcance y vigencia.

**Errores frecuentes:**

- Creer que cualquier acceso fuera de la regla general es un incumplimiento.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`, `impact:consumers`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `exception-permit`

### q14-2

**Objetivo:** Entender que una excepción tiene alcance.

**Contexto:** La solicitud es del mismo sujeto y finalidad que la excepción, con una columna más.

**Pregunta:** En «M13 · Excepción vigente, fuera de su alcance» la excepción está vigente y aun así se deniega. ¿Por qué?

**Respuesta:** El motor decide «Denegar» (rule-deny(D-FINALIDAD, correo)). El alcance de la excepción es U-ANA · read · silver.clientes (cliente, ciudad, segmento) · analisis-comercial: la columna adicional queda fuera, así que la excepción no aplica.

**Por qué:** La excepción respalda solo lo que cubre su alcance. Lo demás sigue regido por la política.

**Cómo comprobarlo:** Abra «M13 · Excepción vigente, fuera de su alcance» y compare las columnas pedidas con el alcance de la excepción.

**Errores frecuentes:**

- Creer que una excepción vigente abre todo el activo.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`, `impact:consumers`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `default-deny`

### q14-3

**Objetivo:** Separar la falla del control (incidente) de su efecto posible (incumplimiento) y de la excepción.

**Contexto:** La excepción venció antes de la solicitud, y un PEP conservaba una copia local desactualizada.

**Pregunta:** En «M13 · Excepción vencida con una copia local (incidente 6)» el motor deniega y, sin embargo, el PEP entregó. ¿Es una excepción, un incumplimiento o un incidente?

**Respuesta:** Es un incumplimiento (entrega tras una decisión registrada como denegación) causado en este caso por el incidente n.º 6, excepción vencida. No es una excepción: ya no hay vigencia. El motor decidió «Denegar»; el PEP no lo aplicó.

**Por qué:** El incidente es la falla del control y puede causar el incumplimiento, que es la actuación contraria a la política sin excepción que la ampare; la excepción vencida deja de respaldar.

**Cómo comprobarlo:** Abra «M13 · Excepción vencida con una copia local (incidente 6)» y mire la conciliación y el registro de incidentes.

**Errores frecuentes:**

- Creer que la excepción seguía valiendo porque el PEP entregó.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`, `impact:consumers`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `delivered-after-deny`, `exception-expired`

### q14-4

**Objetivo:** Reconocer que una prohibición estructural no se exceptúa.

**Contexto:** La regla D-GOLD-RESTRINGIDO, que prohíbe publicar esas columnas en Gold, es estructural.

**Pregunta:** En «M12b · Excepción rechazada sobre una prohibición estructural» se intenta una excepción sobre la publicación de columnas prohibidas en Gold. ¿Qué ocurre con el borrador?

**Respuesta:** El motor decide «Denegar» (exception-rejected(D-GOLD-RESTRINGIDO)). Se rechazó EX-GOLD (regla D-GOLD-RESTRINGIDO).

**Por qué:** Las prohibiciones estructurales no admiten excepción: proteger el límite es el propósito de la regla.

**Cómo comprobarlo:** Abra «M12b · Excepción rechazada sobre una prohibición estructural» y mire el borrador rechazado y la regla que lo impide.

**Errores frecuentes:**

- Creer que aprobar una excepción siempre la hace efectiva.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`, `impact:consumers`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `exception-rejected`, `structural-deny`

### q14-5

**Objetivo:** Detectar un incumplimiento causado por una revocación no aplicada.

**Contexto:** La caché del PEP sirve decisiones anteriores durante un tiempo.

**Pregunta:** Con «M11 · Antes de revocar el acceso» mire el incidente n.º 5. ¿Qué acceso quedó sin respaldo y cómo se detecta?

**Respuesta:** Se detectan 2 hallazgos atribuibles al incidente n.º 5 (acceso sin registro de decisión y entrega que un punto de decisión sano denegaría): la solicitud posterior a la revocación se sirvió de la caché y no dejó registro.

**Por qué:** La revocación existe en la política, pero el control que debía aplicarla falló: la conciliación lo ve porque compara lo entregado con lo decidido.

**Cómo comprobarlo:** Abra «M11 · Antes de revocar el acceso» y mire la conciliación: accesos sin decisión y entregas que un PDP sano denegaría.

**Errores frecuentes:**

- Creer que la revocación basta si el PEP no la aplica.

**Evidencia:** `request:card`, `audit:chain`, `audit:access`, `impact:consumers`

**Oculta bajo el candado:** `audit:outcome`, `audit:integrity`, `audit:gaps`, `audit:reconciliation`, `audit:incidents`, `audit:findings`, `audit:kinds`, `audit:reevaluation`, `impact:entries`, `impact:review`, `impact:past`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `no-decision`, `recomputed-deny`

## Capítulo 15 · Indicadores y madurez

### q15-1

**Objetivo:** Leer el índice de mínimo privilegio como cociente de cuádruplas usadas y alcanzables.

**Contexto:** El índice relaciona lo que se ejerció con lo que era posible ejercer.

**Pregunta:** En «M26 · Sin el rol de más» aún no se asignó el rol de más. ¿Cuál es el índice de mínimo privilegio y qué significa?

**Respuesta:** El valor actual en esta solicitud, antes del incidente 1 (línea base), es 6,4 %, con 110 cuádruplas alcanzables y 7 usadas. Dice cuánto de lo posible se usa; un valor bajo pide revisar, no prueba una falla.

**Por qué:** El índice es un cociente: depende de lo alcanzable y de lo ejercido.

**Cómo comprobarlo:** Abra «M26 · Sin el rol de más», vaya al bloque de mínimo privilegio y lea la ejecución de referencia.

**Errores frecuentes:**

- Creer que un índice bajo es siempre una falla.

**Evidencia:** `request:card`

**Oculta bajo el candado:** `indicators:catalog`, `indicators:requests`, `indicators:authorizations`, `indicators:lifecycle`, `indicators:privilege`, `indicators:maturity`, `quality:gate`, `quality:fitness`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `línea base`

### q15-2

**Objetivo:** Ver el efecto del incidente 1 sobre el indicador.

**Contexto:** El rol añade lo que ese sujeto puede alcanzar, y la solicitud ejerce una parte.

**Pregunta:** En «M26 · Con el rol de más (incidente 1)» se asignó el rol de más. ¿Cómo cambia el índice de mínimo privilegio y qué crece más, lo alcanzable o lo ejercido?

**Respuesta:** El índice pasa de 6,4 % a 7,0 %: el incidente añade 5 cuádruplas alcanzables y 1 usada. La revisión de accesos señala U-ANA con custodian. El motor decide «Permitir con obligaciones» (rule-permit(P-CUS)).

**Por qué:** El indicador cambia porque crece lo alcanzable y lo ejercido, y puede subir porque el privilegio se ejerce; no dice si hubo un uso indebido. El exceso lo detecta la revisión de accesos.

**Cómo comprobarlo:** Abra «M26 · Con el rol de más (incidente 1)» y compare el bloque de mínimo privilegio con y sin el incidente.

**Errores frecuentes:**

- Creer que el índice siempre baja con permisos excesivos: depende de si el rol de más también se ejerce.
- Creer que el índice prueba un acceso indebido.

**Evidencia:** `request:card`

**Oculta bajo el candado:** `indicators:catalog`, `indicators:requests`, `indicators:authorizations`, `indicators:lifecycle`, `indicators:privilege`, `indicators:maturity`, `quality:gate`, `quality:fitness`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `custodian`

### q15-3

**Objetivo:** No confundir un indicador nulo con un cero.

**Contexto:** Un indicador sin datos suficientes se muestra como nulo con su motivo.

**Pregunta:** Con «M01 · Una decisión que se cuenta» mire los indicadores sin valor. ¿Qué hay que leer antes de interpretar un nulo?

**Respuesta:** 0 indicadores no tienen valor. Se lee la razón que cada uno explica: sin datos, el valor no es cero, es desconocido.

**Por qué:** Un nulo declara que no hay base para calcular; un cero es una medición.

**Cómo comprobarlo:** Abra «M01 · Una decisión que se cuenta» y recorra los grupos del panel en busca de indicadores sin valor.

**Errores frecuentes:**

- Creer que nulo significa cero.

**Evidencia:** `request:card`

**Oculta bajo el candado:** `indicators:catalog`, `indicators:requests`, `indicators:authorizations`, `indicators:lifecycle`, `indicators:privilege`, `indicators:maturity`, `quality:gate`, `quality:fitness`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `desconocido`

### q15-4

**Objetivo:** Leer un contador con su definición y sus límites.

**Contexto:** Las denegaciones se cuentan por razón principal.

**Pregunta:** Con «M03 · Una denegación que se cuenta» se cuenta una denegación por regla. ¿Cuántas denegaciones hay y qué no dice ese número?

**Respuesta:** Hay 2 solicitudes denegadas en la ejecución. Un número de denegaciones no distingue si el control funciona bien (bloquea lo que debe) o mal (bloquea de más); eso lo dicen los límites del indicador. M03 se denegó por rule-deny(D-FINALIDAD, correo).

**Por qué:** Un contador no es un veredicto: sin su definición y límites, el mismo número sirve para decir cosas opuestas.

**Cómo comprobarlo:** Abra «M03 · Una denegación que se cuenta» y lea el indicador de solicitudes denegadas con su definición y sus límites.

**Errores frecuentes:**

- Creer que menos denegaciones es mejor gobernanza.

**Evidencia:** `request:card`

**Oculta bajo el candado:** `indicators:catalog`, `indicators:requests`, `indicators:authorizations`, `indicators:lifecycle`, `indicators:privilege`, `indicators:maturity`, `quality:gate`, `quality:fitness`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `sin veredicto`, `rule-deny`

### q15-5

**Objetivo:** Distinguir concepto de madurez de puntuación.

**Contexto:** La madurez es un marco para ubicar capacidades, no un indicador del panel.

**Pregunta:** ¿Qué puntuación de madurez da el panel y qué marcos cita?

**Respuesta:** Ninguna: el panel no puntúa madurez. Cita DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez solo como conceptos y declara que no hay alineación formal.

**Por qué:** Citar un marco como concepto no es evaluarlo: el simulador no certifica ni puntúa.

**Cómo comprobarlo:** Abra «M01 · Una decisión que se cuenta» y lea la nota de madurez del panel.

**Errores frecuentes:**

- Creer que el simulador alinea la gobernanza con un estándar.

**Evidencia:** `request:card`

**Oculta bajo el candado:** `indicators:catalog`, `indicators:requests`, `indicators:authorizations`, `indicators:lifecycle`, `indicators:privilege`, `indicators:maturity`, `quality:gate`, `quality:fitness`, `card:decision`, `card:reasons`, `card:obligations`, `engine:combine`, `engine:obligations`, `engine:delivery`, `audit:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `sin alineación formal`, `no puntúa`

## Capítulo 16 · Laboratorio experimental

### q16-1

**Objetivo:** Predecir resultado, razón y obligaciones de una solicitud y contrastarlos.

**Contexto:** Un analista pide un agregado con una finalidad declarada. Hay que decidir sin ver la solución.

**Pregunta:** En «A · Agregado con supresión», ¿cuál es el resultado, la razón principal y qué obligaciones exige la política?

**Respuesta:** Resultado «Permitir con obligaciones», razón principal: Una política lo permite. Obligaciones: Suprimir grupos pequeños. El oráculo coincide con el motor. Acertar exige las tres cosas a la vez.

**Por qué:** Decidir exige tres cosas a la vez: el resultado, la razón y lo que se debe cumplir antes de entregar.

**Cómo comprobarlo:** Abra «A · Agregado con supresión», registre su predicción y pulse «Ejecutar y contrastar».

**Errores frecuentes:**

- Creer que permitir significa entregar todo lo pedido.
- Dar solo el resultado sin la razón ni las obligaciones.

**Evidencia:** `request:card`, `request:policies`, `lab:case`

**Oculta bajo el candado:** `lab:verdict`, `lab:engine`, `lab:oracle`, `lab:batch`, `lab:activity-queue`, `lab:activity-exception`, `lab:activity-attacker`, `lab:activity-committee`, `lab:activity-auditor`, `card:decision`, `card:reasons`, `card:obligations`, `audit:record`, `engine:combine`, `engine:obligations`, `engine:delivery`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `Acertar exige`, `oráculo coincide`

### q16-2

**Objetivo:** Aplicar la separación de funciones y la aprobación por el Owner.

**Contexto:** Una persona de ingeniería aprueba un acceso temporal que ella misma pide.

**Pregunta:** En «E · Aprobación de un acceso», ¿se aprueba el acceso temporal y por qué?

**Respuesta:** Resultado «Denegar» (razón principal: Quien aprueba es quien solicita). Quien aprueba es quien solicita y no es el Owner del activo.

**Por qué:** La separación de funciones impide que quien pide se autorice a sí mismo; solo el Owner aprueba.

**Cómo comprobarlo:** Abra «E · Aprobación de un acceso» y compare quién pide y quién aprueba.

**Errores frecuentes:**

- Creer que cualquier rol técnico puede aprobar sus propios accesos.

**Evidencia:** `request:card`, `request:policies`, `lab:case`

**Oculta bajo el candado:** `lab:verdict`, `lab:engine`, `lab:oracle`, `lab:batch`, `lab:activity-queue`, `lab:activity-exception`, `lab:activity-attacker`, `lab:activity-committee`, `lab:activity-auditor`, `card:decision`, `card:reasons`, `card:obligations`, `audit:record`, `engine:combine`, `engine:obligations`, `engine:delivery`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `no es el Owner del activo`, `solo el Owner`

### q16-3

**Objetivo:** Reconocer el uso indirecto de una columna fuera de alcance.

**Contexto:** El resultado entregado no contendría la columna, pero el filtro sí depende de ella.

**Pregunta:** En «G · Filtro por identificador», el agregado se filtra por una columna que no se puede entregar. ¿Qué decide el motor?

**Respuesta:** Resultado «Denegar» (razón principal: Uso indirecto de una columna fuera de alcance). Filtrar por una columna que no se entrega permite averiguar su valor por el resultado.

**Por qué:** No basta con no entregar una columna: usarla para filtrar revela su contenido de forma indirecta.

**Cómo comprobarlo:** Abra «G · Filtro por identificador» y compare las columnas entregadas con las que el filtro usa.

**Errores frecuentes:**

- Creer que lo que no se entrega no se puede inferir.

**Evidencia:** `request:card`, `request:policies`, `lab:case`

**Oculta bajo el candado:** `lab:verdict`, `lab:engine`, `lab:oracle`, `lab:batch`, `lab:activity-queue`, `lab:activity-exception`, `lab:activity-attacker`, `lab:activity-committee`, `lab:activity-auditor`, `card:decision`, `card:reasons`, `card:obligations`, `audit:record`, `engine:combine`, `engine:obligations`, `engine:delivery`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `averiguar su valor`, `revela su contenido`

### q16-4

**Objetivo:** Distinguir lo pedido de lo entregado cuando la política recorta columnas.

**Contexto:** El científico de datos pide todo el recurso con una finalidad analítica.

**Pregunta:** En «I · Pedir todo» se piden todas las columnas de clientes con una finalidad de modelado. ¿Qué se entrega?

**Respuesta:** Resultado «Permitir con obligaciones»: 4 columnas entregadas y obligaciones: Entregar solo algunas columnas y Seudonimizar una columna.

**Por qué:** La política permite lo necesario para la finalidad y recorta el resto: pedir todo no es recibir todo.

**Cómo comprobarlo:** Abra «I · Pedir todo» y compare las columnas pedidas con las entregadas.

**Errores frecuentes:**

- Creer que una solicitud permitida entrega todas las columnas pedidas.

**Evidencia:** `request:card`, `request:policies`, `lab:case`

**Oculta bajo el candado:** `lab:verdict`, `lab:engine`, `lab:oracle`, `lab:batch`, `lab:activity-queue`, `lab:activity-exception`, `lab:activity-attacker`, `lab:activity-committee`, `lab:activity-auditor`, `card:decision`, `card:reasons`, `card:obligations`, `audit:record`, `engine:combine`, `engine:obligations`, `engine:delivery`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `recorta el resto`, `columnas entregadas`

### q16-5

**Objetivo:** Interpretar el contraste entre dos implementaciones independientes.

**Contexto:** El simulador ejecuta el motor y un oráculo escrito de forma independiente sobre cada caso.

**Pregunta:** En los doce casos, ¿en cuántos coinciden el motor y el oráculo, y qué significa que difieran?

**Respuesta:** Coinciden 12 de 12. Ninguna diferencia: más confianza, no demostración.

**Por qué:** La coincidencia de dos implementaciones independientes sube la confianza; la diferencia señala un defecto en una de ellas.

**Cómo comprobarlo:** Recorra los casos con «Ejecutar y contrastar» y cuente las coincidencias.

**Errores frecuentes:**

- Creer que dos implementaciones que coinciden demuestran que son correctas.

**Evidencia:** `request:card`, `request:policies`, `lab:case`

**Oculta bajo el candado:** `lab:verdict`, `lab:engine`, `lab:oracle`, `lab:batch`, `lab:activity-queue`, `lab:activity-exception`, `lab:activity-attacker`, `lab:activity-committee`, `lab:activity-auditor`, `card:decision`, `card:reasons`, `card:obligations`, `audit:record`, `engine:combine`, `engine:obligations`, `engine:delivery`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

**Fragmentos que no pueden filtrarse:** `no la demuestra`
