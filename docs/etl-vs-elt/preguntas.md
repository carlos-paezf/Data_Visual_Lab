# ETL vs. ELT: banco de preguntas

Definido en `src/simulations/etl-vs-elt/content/questions.ts` (`QUESTIONS`). Cómo usarlas en clase está en la
[guía docente](guia-docente.md); los capítulos y sus variantes, en [escenarios](escenarios.md).

## Estructura de una pregunta

`Question = { id, chapter, objective, context, prompt, answer, why, misconceptions, demo }`
(`content/types.ts`).

| Campo | Contenido |
|---|---|
| `objective` | Lo que el estudiante debe ser capaz de hacer |
| `context` | Situación concreta, con registros y cifras del escenario |
| `prompt` | Enunciado |
| `answer` | Respuesta esperada |
| `why` | Justificación apoyada en lo que el simulador muestra |
| `misconceptions` | Dos o más errores conceptuales que la pregunta ayuda a detectar |
| `demo` | Capítulo, variante y paso en los que se comprueba la respuesta |

## Recuento

Son 31 preguntas. Todas son abiertas y situacionales: parten de un contexto y piden predecir, explicar o
justificar. No hay preguntas de opción múltiple ni de verdadero o falso, y el módulo no califica respuestas.

| Capítulo | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Preguntas | 2 | 1 | 2 | 2 | 2 | 1 | 4 | 3 | 1 | 3 | 1 | 2 | 2 | 3 | 3 | 1 |

Por lo que piden hacer:

| Tarea | Preguntas |
|---|---|
| Predecir un resultado antes de reproducir | `q-mismo-resultado`, `q-incremental-ciega`, `q-left-sin-ciudad`, `q-catalogo-clave-repetida`, `q-segunda-ejecucion`, `q-reintento-sin-duplicar`, `q-hipotesis-laboratorio` |
| Explicar lo que se observa | `q-elt-carga-primero`, `q-esquema-aguas-abajo`, `q-inner-oculta`, `q-total-por-ciudad`, `q-insert-clave-primaria`, `q-transformar-dentro`, `q-linaje-indicador`, `q-linaje-version-regla`, `q-pii-en-raw`, `q-fallo-no-atomico`, `q-punto-de-reinicio` |
| Clasificar o distinguir | `q-esquema-canonico`, `q-formato-tipo-contenido`, `q-nulo-vs-invalido` |
| Decidir y justificar | Las diez restantes |

Esta agrupación es una lectura de los enunciados; el código no guarda un campo de tipo.

## Dónde aparecen

- **Panel del docente**, sección Preguntas: lista las del capítulo actual (`questionsOf(chapterId)`, en
  `components/TeacherDrawer.tsx`), con la respuesta plegada.
- **«Proyectar pregunta»**: abre una tarjeta sobre el escenario con el contexto y el enunciado; la respuesta, la
  justificación y los errores frecuentes se revelan con un botón. Esc la cierra.
- **Fichas de incidente**: catorce de los quince incidentes enlazan una pregunta (`IncidentInfo.question`). El
  incidente «Archivo incompleto» no tiene ninguna.

## Banco

«Dónde se demuestra» resume el campo `demo` en términos de las variantes del capítulo. «Laboratorio» indica que
la comparación completa pide cambiar una opción en ese modo.

| Id | Cap. | Enunciado (resumido) | Dónde se demuestra |
|---|---|---|---|
| `q-elt-carga-primero` | 1 | ¿Por qué ELT lleva al destino registros sin validar ni convertir? | Paso 2 y paso 13: lado de la frontera del destino en cada tubería |
| `q-mismo-resultado` | 1 | ¿Publicarán ETL y ELT tablas distintas? ¿Qué registros y qué total? | Último paso: tablas publicadas y cuarentena de ambas |
| `q-esquema-canonico` | 2 | Tres diferencias entre las fuentes que hay que resolver antes de sumar | Vista Fuentes; paso 3, comparador de R01 y R04 |
| `q-incremental-ciega` | 3 | Diferencias entre destino y fuente tras la segunda extracción | Variante «Incremental por marca temporal», lista de desviaciones; después CDC y carga completa |
| `q-elegir-extraccion` | 3 | Estrategia que no relee toda la tabla y refleja borrados y correcciones | Las tres variantes: filas leídas y desviaciones |
| `q-etl-conserva-crudos` | 4 | ¿Puede un equipo de ETL entregar los originales? ¿De qué depende? | Vista Zonas en el último paso, cuatro variantes |
| `q-conservar-originales` | 4 | Razones y condición para conservar los ocho originales | Variantes con Raw conservada y staging persistente; contraste con «Error de transformación» del capítulo 15 |
| `q-esquema-aguas-abajo` | 5 | Paso y motivo por los que se detienen cuatro registros con cada política | Variantes «Columna renombrada»: cuarentena de R04 |
| `q-cambio-de-tipo` | 5 | ¿Debe publicarse un importe numérico correcto que cambió de tipo? | Variantes «Tipo cambiado»: paso 3 y total final |
| `q-formato-tipo-contenido` | 6 | Clasificar cuatro transformaciones; cuál añade información | Vista Registro sobre R01 en los pasos 5, 7 y 11; catálogo en el paso 9 |
| `q-nulo-vs-invalido` | 7 | ¿Son el mismo problema un nulo, un importe negativo y una fecha inexistente? | Variante «Valor nulo · a cuarentena», vista Cuarentena: R92, R05, R06 |
| `q-imputar-promedio` | 7 | Qué indicadores cambian al imputar 0; ¿corrección técnica o decisión de negocio? | Las tres variantes de valor nulo: promedio en el último paso |
| `q-duplicado-eliminar` | 7 | Qué ocurre con R03 en la tabla publicada y como evidencia | Variante «Escenario base», paso 8, inspector de R03 |
| `q-fuente-de-verdad` | 7 | Con qué información se elige entre dos versiones contradictorias | Las dos variantes de duplicado contradictorio: total de Bogotá |
| `q-inner-oculta` | 8 | Qué registro deja de ser visible con INNER JOIN si las cifras coinciden | Variante «INNER sin validar», pasos 11 y 12. Laboratorio: activar la validación de salida |
| `q-left-sin-ciudad` | 8 | Filas, total y aspecto de T006 con LEFT JOIN | Variante «LEFT sin validar» frente a «Validación previa»: vistas JOIN y Agregación |
| `q-catalogo-clave-repetida` | 8 | Qué ocurre con T001 y T003 con y sin validación del catálogo | Las dos variantes de catálogo duplicado |
| `q-total-por-ciudad` | 9 | Registros que componen el total de Bogotá; por qué Cali aporta una venta | Vista Agregación en el paso 14: Bogotá y Cali |
| `q-segunda-ejecucion` | 10 | Filas y total tras la segunda ejecución con cada estrategia | Las cuatro variantes: destino antes y después de la segunda carga |
| `q-insert-clave-primaria` | 10 | Estado del destino tras el error de INSERT; ¿mejor que APPEND? | Variantes INSERT y APPEND en el último paso |
| `q-overwrite-o-merge` | 10 | Cuál de las dos dejaría de ser correcta y qué necesita la otra | Variantes OVERWRITE y MERGE: identificadores de destino (V-0001…) |
| `q-transformar-dentro` | 11 | Qué significa transformar «dentro» del destino | Vista Capas y código SQL, pasos 2 a 13 de ELT |
| `q-linaje-indicador` | 12 | Cadena de evidencias para defender la cifra de Bogotá | Vista Linaje en el último paso: hasta R01, R04 y K01 |
| `q-linaje-version-regla` | 12 | Qué dato del linaje explica un cambio de etiqueta sin cambio de cifras | Variantes v1 y v2: versión de la regla de ciudades |
| `q-reglas-cambiantes` | 13 | Arquitectura recomendada con reglas que cambian a menudo | Variantes «Reglas cambiantes» y «Reglas estables». Laboratorio: número de reprocesos |
| `q-etl-favorable` | 13 | Tres parámetros que inclinan el costo a favor de ETL | Variante «Cómputo del destino caro» frente a la variante por defecto. Laboratorio: un parámetro cada vez |
| `q-pii-en-raw` | 14 | En qué zona queda el correo en claro y qué riesgos crea | Variante «Sin control»: estado del correo en el paso 2 y en el último |
| `q-control-no-sigla` | 14 | ¿Protege ETL por diseño? Dónde queda el correo y qué lo evita | Variantes «Sin control» y «Sin control con staging persistente» |
| `q-enmascarar-o-minimizar` | 14 | Qué opción aplica mejor la minimización de datos | Variantes «Enmascarar» y «No cargar el dato»: indicadores sin variación |
| `q-fallo-no-atomico` | 15 | Qué muestra el tablero tras el fallo; qué habría quedado con carga atómica | Variante «Carga parcial sin reintento» frente a «Carga con transacción» |
| `q-reintento-sin-duplicar` | 15 | Filas y total tras el reintento con APPEND y con MERGE | Las dos variantes de carga sin transacción con reintento: paso de reintento |
| `q-punto-de-reinicio` | 15 | Desde dónde reanuda cada variante y cuál vuelve a las fuentes | Variante «Error de transformación»: ETL sin staging frente a ELT |
| `q-hipotesis-laboratorio` | 16 | Qué contadores cambiarán y cuál debe mantenerse | Laboratorio: dos ejecuciones cambiando solo la proporción de clientes inexistentes |

## Preguntas enlazadas desde incidentes

| Incidente | Pregunta |
|---|---|
| Campo ausente, Fecha inválida | `q-nulo-vs-invalido` |
| Valor nulo | `q-imputar-promedio` |
| Importe inválido | `q-formato-tipo-contenido` |
| Duplicado exacto | `q-duplicado-eliminar` |
| Duplicado contradictorio | `q-fuente-de-verdad` |
| Cliente inexistente | `q-inner-oculta` |
| Clave duplicada en el catálogo | `q-catalogo-clave-repetida` |
| Cambio de nombre de columna | `q-esquema-aguas-abajo` |
| Cambio de tipo | `q-cambio-de-tipo` |
| Fallo de persistencia | `q-reintento-sin-duplicar` |
| Reejecución | `q-segunda-ejecucion` |
| Cambio de regla | `q-linaje-version-regla` |
| Exposición de un atributo sensible | `q-pii-en-raw` |

## Uso en modo Evaluación

Con las respuestas bloqueadas, las vistas ocultan veredictos, clasificaciones y valores esperados, y las
variantes se rotulan «Variante A», «Variante B»… El estudiante puede reproducir el escenario y predecir; la
respuesta de la tarjeta sigue plegada hasta que el docente la revela.

## Añadir una pregunta

Se añade un objeto a `QUESTIONS` con los nueve campos. `tests/etl-module.test.ts` comprueba que cada capítulo
tenga al menos una pregunta, que los identificadores no se repitan, que ningún campo de texto esté vacío, que
haya al menos dos errores conceptuales y que las preguntas enlazadas desde incidentes existan.
