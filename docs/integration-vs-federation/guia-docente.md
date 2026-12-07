# Guía docente · Integración vs. Federación

Generada desde `src/simulations/integration-vs-federation/content/teacherGuide.ts` y `chapters.ts`. No la edite a mano:
regenérela con `UPDATE_IVF_DOCS=1 npx vitest run ivf-docs`. Las notas no repiten cifras: las cifras salen del simulador.

## Capítulo 1 · Fundamentos

**Objetivo:** Distinguir integración física, integración lógica y federación a partir de un mismo informe.

**Pregunta guía:** ¿Cómo llega el mismo informe de ventas por ciudad a la pantalla si los datos viven en tres sistemas distintos?

**Duración sugerida:** 20 min

**Preparación**

- Tenga a mano el informe de ventas por ciudad como pregunta de negocio, antes de hablar de tecnología.
- Decida si presentará primero la federación o la integración; el resultado es el mismo, lo que cambia es cuándo y dónde se mueven los datos.

**Secuencia en el simulador**

- Ejecute la federación operador por operador y nombre dónde corre cada uno.
- Cambie a la integración y señale las dos fases: carga y consulta.
- Abra el comparador y lea la marca de equivalencia contra la referencia independiente.

**Para discutir**

- ¿Qué ruta «no copia datos»? Pida que lo justifiquen antes de mirar los bytes.
- ¿Qué pierde y qué gana cada ruta si las fuentes cambian a media mañana?

**Errores frecuentes**

- Creer que federar es «no mover datos»: se mueven en cada consulta.
- Creer que integrar es siempre más rápido: lo es en la consulta, no en la carga.

**Cómo evaluar**

- Pida que expliquen con sus palabras por qué dos rutas distintas dan la misma cifra en la misma instantánea.

## Capítulo 2 · Sistemas heterogéneos

**Objetivo:** Describir fuentes, esquemas y capacidades de cada conector, y deducir qué se puede delegar a cada uno.

**Pregunta guía:** ¿Qué sabe hacer cada fuente por sí misma y qué consecuencias tiene para lo que se puede delegar?

**Duración sugerida:** 25 min

**Preparación**

- Repase la matriz de capacidades: filtro, proyección, agregación, join y operadores admitidos.
- Ubique las columnas personales del CRM; se retomarán en el capítulo de seguridad.

**Secuencia en el simulador**

- Recorra las cuatro fuentes y lea su motor simulado, su esquema y su versión.
- Compare los nombres de columna del ERP con los canónicos.
- Deduzca con el grupo qué se puede delegar a cada conector antes de ver el plan.

**Para discutir**

- ¿Qué significa que un conector «solo filtre por igualdad»?
- ¿Quién es dueño del esquema canónico y qué pasa cuando una fuente cambia un nombre de columna?

**Errores frecuentes**

- Suponer que todas las fuentes SQL son equivalentes.
- Confundir capacidad declarada con capacidad correcta (se verá en el capítulo 6).

**Cómo evaluar**

- Dé una consulta nueva y pida que predigan qué operadores se delegarían y a qué fuente.

## Capítulo 3 · Integración materializada

**Objetivo:** Seguir extracción, carga y consulta en el almacén: la consulta ya no toca las fuentes.

**Pregunta guía:** ¿Qué pasa en la carga y qué queda para la consulta cuando los datos ya están en el DWH?

**Duración sugerida:** 20 min

**Preparación**

- Prepare la idea de las dos fases: lo que ocurre en la carga y lo que ocurre en la consulta.

**Secuencia en el simulador**

- Avance hasta el final de la carga y observe los bytes que cruzan la red.
- Siga la consulta sobre el DWH: ya no toca las fuentes.
- Abra las métricas y separe lo observado de lo estimado.

**Para discutir**

- ¿Cuándo es razonable pagar la carga completa?
- ¿Qué decisión de negocio tolera datos de la última sincronización?

**Errores frecuentes**

- Creer que la copia es una «réplica en vivo».
- Olvidar el costo de almacenar y mantener la copia.

**Cómo evaluar**

- Pida que ubiquen en el diagrama dónde está el riesgo de datos viejos.

## Capítulo 4 · Federación y virtualización

**Objetivo:** Seguir la consulta federada operador por operador e identificar dónde corre cada uno.

**Pregunta guía:** ¿Qué hace cada fuente y qué hace el motor federado cuando se ejecuta una sola consulta lógica?

**Duración sugerida:** 25 min

**Preparación**

- Decida si mostrará primero la variante con delegación o la que no delega.

**Secuencia en el simulador**

- Ejecute la federación con delegación y localice los operadores que corren en cada fuente.
- Repita sin delegación y compare bytes y operadores del motor federado.
- Use el conmutador LEFT/INNER para explicar la fila sin correspondencia.

**Para discutir**

- ¿Quién ejecuta el trabajo cuando se delega: la fuente o el motor?
- ¿Qué riesgo tiene cargar a la fuente operativa con consultas analíticas?

**Errores frecuentes**

- Interpretar la diferencia LEFT/INNER como un error del motor.
- Creer que delegar más siempre es mejor.

**Cómo evaluar**

- Pida que justifiquen, con una cifra, qué variante enviaría menos bytes.

## Capítulo 5 · Plan de ejecución

**Objetivo:** Leer un plan lógico y su plan físico, y explicar cada decisión del planificador.

**Pregunta guía:** ¿En qué se convierte una consulta lógica cuando el planificador conoce las capacidades de cada fuente?

**Duración sugerida:** 25 min

**Preparación**

- Recuerde que el EXPLAIN es ilustrativo: no es la salida de un motor real.

**Secuencia en el simulador**

- Lea el plan lógico y pida al grupo que prediga el físico.
- Pulse un nodo del plan físico y siga su línea del EXPLAIN.
- Lea las decisiones del planificador y busque la capacidad que falta.

**Para discutir**

- ¿Qué parte del plan puede cambiar sin que cambie el resultado?
- ¿Por qué conviene que el planificador deje constancia de sus decisiones?

**Errores frecuentes**

- Confundir plan lógico y físico.
- Pensar que el plan es fijo: depende de las capacidades declaradas.

**Cómo evaluar**

- Pida que expliquen una decisión del planificador citando la fuente y la capacidad.

## Capítulo 6 · Predicate Pushdown

**Objetivo:** Calcular la transferencia con y sin filtro delegado, y ver cómo cambia con la selectividad.

**Pregunta guía:** ¿Cuántas filas cruzan la red si el filtro se aplica en la fuente en lugar de en el motor federado?

**Duración sugerida:** 30 min

**Preparación**

- Prepare dos selectividades contrastantes para el laboratorio.
- Separe en la clase dos ideas: «el conector lo admite» y «es seguro delegarlo».

**Secuencia en el simulador**

- Compare sin delegación y con filtro delegado: el resultado es el mismo, cambian las filas transferidas.
- Mueva la selectividad hasta 100 % y observe que el ahorro desaparece.
- Pase a «Semántica distinta» y compare el plan correcto con la delegación insegura.

**Para discutir**

- ¿Quién decide cuándo una comparación de texto es la misma?
- ¿Por qué existe una configuración insegura en un simulador?

**Errores frecuentes**

- Creer que si el conector admite el operador, delegarlo no cambia el resultado.
- Atribuir la diferencia a datos sucios y no a la semántica de comparación.

**Cómo evaluar**

- Pida que señalen qué grupo aparece de más en la variante insegura y por qué.

## Capítulo 7 · Projection y Aggregation Pushdown

**Objetivo:** Explicar qué agregados se pueden combinar a partir de parciales y qué conectores pueden agregar.

**Pregunta guía:** ¿Qué agregados se pueden calcular por partes en cada fuente y combinar después, y cuáles no?

**Duración sugerida:** 25 min

**Preparación**

- Recuerde qué funciones se pueden combinar a partir de parciales y cuáles no.

**Secuencia en el simulador**

- Con AVG, observe cómo la fuente devuelve suma y conteo.
- Con COUNT DISTINCT, observe que el planificador no delega.
- Observe que el ERP no agrega: su parcial corre en el motor.

**Para discutir**

- ¿Por qué sumar conteos distintos parciales cuenta dos veces?
- ¿Cuándo delegar la agregación puede mover más bytes que no hacerlo?

**Errores frecuentes**

- Creer que toda agregación se puede repartir.
- Suponer que delegar siempre ahorra bytes.

**Cómo evaluar**

- Dé una función de agregación nueva y pida que decidan si se puede combinar.

## Capítulo 8 · Joins distribuidos

**Objetivo:** Comparar estrategias de join distribuido y explicar el efecto de la cardinalidad y de las claves nulas o duplicadas.

**Pregunta guía:** ¿Dónde conviene que corra el join cuando las dos tablas viven en sistemas distintos, y qué pasa con las claves repetidas o nulas?

**Duración sugerida:** 30 min

**Preparación**

- Elija un caso donde las claves se repitan y otro donde haya claves nulas.

**Secuencia en el simulador**

- Cambie la estrategia en el escenario base: las filas no cambian, los bytes sí.
- Pase a muchos a muchos y observe la multiplicación de filas.
- Pruebe el caso de tipos incompatibles y lea el error.

**Para discutir**

- ¿Cuándo conviene mover la tabla pequeña?
- ¿Por qué una clave nula nunca empareja?

**Errores frecuentes**

- Pensar que el join es una operación de una sola forma.
- No distinguir cardinalidad de número de filas.

**Cómo evaluar**

- Pida que elijan una estrategia para un caso nuevo y la justifiquen con las cardinalidades.

## Capítulo 9 · Vigencia y consistencia

**Objetivo:** Explicar por qué dos rutas dan cifras distintas en un instante.

**Pregunta guía:** ¿Por qué la integración y la federación pueden dar cifras distintas a la misma hora, si la consulta es la misma?

**Duración sugerida:** 25 min

**Preparación**

- Aclare que los instantes son del reloj simulado.

**Secuencia en el simulador**

- Empiece por la instantánea integrada anterior y lea la tabla de versiones.
- Pase a lecturas de versiones diferentes y discuta por qué la combinación no es consistente.
- Compare con la instantánea consistente.

**Para discutir**

- ¿Qué instante de reloj sería «ahora» si cada fuente se lee cuando responde?
- ¿Quién gana si dos rutas difieren y ambas son correctas?

**Errores frecuentes**

- Tomar toda diferencia entre rutas como un defecto.
- Creer que la federación siempre devuelve lo mismo que el DWH.

**Cómo evaluar**

- Pida que expliquen la diferencia entre dos cifras usando solo las versiones leídas.

## Capítulo 10 · Caché y materialización

**Objetivo:** Predecir aciertos, expiración y riesgo de datos viejos.

**Pregunta guía:** ¿Cuándo una caché acierta, cuándo expira y cuándo sirve un dato que ya cambió en origen?

**Duración sugerida:** 30 min

**Preparación**

- Prepare el cambio de t = 60 s en el ERP como hilo conductor.

**Secuencia en el simulador**

- Con TTL, ubique el acierto con datos viejos.
- Cambie a TTL con invalidación y compare.
- Observe que el gestor falla la caché aunque el analista ya la llenó.
- Compare las tres materializaciones.

**Para discutir**

- ¿Qué TTL es aceptable para este informe y quién decide?
- ¿Por qué la clave incluye la autorización?

**Errores frecuentes**

- Creer que un acierto siempre es un dato actual.
- Olvidar que la caché es otro lugar donde viven datos sensibles.

**Cómo evaluar**

- Pida que predigan el resultado de la solicitud siguiente en la línea de tiempo antes de verla.

## Capítulo 11 · Rendimiento y costos

**Objetivo:** Separar lo observado, lo estimado y lo supuesto.

**Pregunta guía:** ¿Qué cifras de rendimiento y de costo mide el motor, cuáles estima un modelo y cuáles son supuestos de quien configura?

**Duración sugerida:** 30 min

**Preparación**

- Tenga clara la diferencia entre observado, estimado y supuesto.
- Recuerde que las unidades son ilustrativas, no tarifas de un proveedor.

**Secuencia en el simulador**

- Señale las tres etiquetas y lea cada bloque.
- Cambie el número de consultas y observe el cruce de costos.
- Pida un valor fuera de rango y lea el aceptado.

**Para discutir**

- ¿Qué parte del costo es de quien configura y no del sistema?
- ¿Cuánto cambia la conclusión si cambia un precio supuesto?

**Errores frecuentes**

- Presentar un costo estimado como medición.
- Olvidar que el resultado depende del horizonte elegido.

**Cómo evaluar**

- Pida que identifiquen, en una cifra de costo, qué parte es observada y cuál es supuesta.

## Capítulo 12 · Disponibilidad

**Objetivo:** Elegir una política ante una fuente caída.

**Pregunta guía:** ¿Qué entrega la consulta cuando una fuente no responde, y cuándo es honesto publicar un resultado parcial?

**Duración sugerida:** 25 min

**Preparación**

- Decida con anticipación qué política defendería el grupo para una consulta de negocio.

**Secuencia en el simulador**

- Marque el ERP como caído y compare «Fallar» con «Parcial».
- Marque el CRM y observe que no hay parcial posible.
- Use el incidente de reintento y lea la latencia.

**Para discutir**

- ¿Cuándo es honesto publicar un resultado parcial?
- ¿Qué decisión se tomaría con un total que silenciosamente omite una fuente?

**Errores frecuentes**

- Tratar un fallo como «cero filas».
- Publicar un parcial sin su marca de completitud.

**Cómo evaluar**

- Pida que redacten el aviso que acompañaría a un resultado parcial.

## Capítulo 13 · Seguridad y privacidad

**Objetivo:** Mostrar que una optimización no salta permisos.

**Pregunta guía:** ¿Qué ve cada rol cuando la consulta se delega, se copia o se guarda en caché, y dónde se aplica cada control?

**Duración sugerida:** 30 min

**Preparación**

- Recuerde que el modelo es educativo y local: no es una implementación de seguridad empresarial.
- Tenga presente la lista de columnas personales del capítulo 2.

**Secuencia en el simulador**

- Pida las ventas con el rol de analista y luego con el del gestor: lea el filtro y el join que añadió la política.
- Pida el detalle de clientes con los cuatro roles.
- Cambie de variante (delegación, copia) y compruebe que el resultado del gestor no cambia.
- Lea la caché: el gestor no recibe lo que guardó el analista.

**Para discutir**

- ¿Por qué la política se evalúa antes de planificar?
- ¿Qué otras capas, además de la pantalla, deberían aplicar el enmascaramiento?
- ¿Cuándo el motor federado se vuelve un punto de exposición?

**Errores frecuentes**

- Creer que una optimización puede saltarse un permiso porque «ya está en caché».
- Pensar que enmascarar es cosa de la interfaz.

**Cómo evaluar**

- Pida que expliquen por qué la clave de caché incluye el contexto de autorización con un ejemplo.

## Capítulo 14 · Gobernanza y linaje

**Objetivo:** Rastrear una cifra hasta sus registros y versiones.

**Pregunta guía:** ¿De qué registros, fuentes, operadores y versiones sale una cifra concreta del informe?

**Duración sugerida:** 25 min

**Preparación**

- Tenga en mente tres preguntas de un auditor: ¿de qué registros?, ¿qué los transformó?, ¿qué versión?

**Secuencia en el simulador**

- Elija Bogotá y ventas: lea procedencia, ejecución y versiones.
- Elija «Sin correspondencia» y siga el registro sin pareja.
- Active el cambio del CRM y compare federación e integración.

**Para discutir**

- ¿Qué parte del linaje perdería si solo guardara el nombre de las tablas?
- ¿Cómo se defendería una cifra ante una auditoría?

**Errores frecuentes**

- Confundir linaje con lista de tablas.
- Creer que el linaje refleja siempre el estado actual de las fuentes.

**Cómo evaluar**

- Pida que rastreen una cifra distinta y comprueben la marca de reconstrucción.

## Capítulo 15 · Arquitecturas híbridas

**Objetivo:** Justificar una combinación.

**Pregunta guía:** ¿Qué combinación de integración, federación, caché y materialización conviene, según qué criterio?

**Duración sugerida:** 30 min

**Preparación**

- Prepare un criterio por grupo para que cada uno defienda una combinación distinta.

**Secuencia en el simulador**

- Recorra los cinco criterios y observe la opción marcada.
- Compare las dos materializaciones y relacione con qué cambia en el escenario.
- Pida que cada grupo defienda una opción con dos cifras de la tabla y una que la tabla no tiene.

**Para discutir**

- ¿Qué cifra falta en la tabla para decidir de verdad?
- ¿Qué cambia si lo volátil es la dimensión y no los hechos?

**Errores frecuentes**

- Buscar «la mejor» arquitectura sin fijar un criterio.
- Leer «—» como cero.

**Cómo evaluar**

- Evalúe la justificación: debe citar un criterio, una cifra y una limitación.

## Capítulo 16 · Laboratorio

**Objetivo:** Explorar parámetros y defender una predicción.

**Pregunta guía:** ¿Qué predice usted antes de ejecutar, y cuánto se parece el resultado del motor a esa predicción?

**Duración sugerida:** 35 min

**Preparación**

- Pida a cada pareja que escriba su predicción en papel antes de tocar el simulador.
- Fije una semilla común para comparar resultados entre parejas.

**Secuencia en el simulador**

- Registre la predicción y ejecute.
- Pida un valor fuera de rango y lea el aceptado.
- Repita con los mismos parámetros y compruebe que el resultado es idéntico.
- Cambie solo la semilla y observe qué cambia.

**Para discutir**

- ¿Qué parte de su predicción fue aritmética y cuál fue intuición?
- ¿Qué parámetro movería primero para romper su propia conclusión?

**Errores frecuentes**

- Cambiar un parámetro después de registrar la predicción (invalida el registro).
- Predecir con los valores solicitados y no con los aceptados.

**Cómo evaluar**

- Compare la predicción con el resultado y pida una explicación de cada diferencia.
