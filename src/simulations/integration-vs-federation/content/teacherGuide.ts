/**
 * Notas extensas para el docente, por capítulo. Es contenido privado del panel docente (no se proyecta). No repiten cifras del
 * simulador: las cifras salen del dominio y cambian con el escenario; aquí van la preparación, la secuencia, las preguntas para
 * discutir, los errores frecuentes y cómo evaluar.
 */
export interface TeacherGuide {
  /** Duración sugerida en minutos. */
  minutes: number;
  /** Qué preparar antes de la sesión. */
  prepare: readonly string[];
  /** Secuencia sugerida en el simulador. */
  steps: readonly string[];
  /** Preguntas para discutir con el grupo. */
  discuss: readonly string[];
  /** Errores y concepciones previas frecuentes. */
  pitfalls: readonly string[];
  /** Cómo comprobar que el grupo lo entendió. */
  assess: readonly string[];
}

export const TEACHER_GUIDE: Readonly<Record<number, TeacherGuide>> = {
  1: {
    minutes: 20,
    prepare: ['Tenga a mano el informe de ventas por ciudad como pregunta de negocio, antes de hablar de tecnología.', 'Decida si presentará primero la federación o la integración; el resultado es el mismo, lo que cambia es cuándo y dónde se mueven los datos.'],
    steps: ['Ejecute la federación operador por operador y nombre dónde corre cada uno.', 'Cambie a la integración y señale las dos fases: carga y consulta.', 'Abra el comparador y lea la marca de equivalencia contra la referencia independiente.'],
    discuss: ['¿Qué ruta «no copia datos»? Pida que lo justifiquen antes de mirar los bytes.', '¿Qué pierde y qué gana cada ruta si las fuentes cambian a media mañana?'],
    pitfalls: ['Creer que federar es «no mover datos»: se mueven en cada consulta.', 'Creer que integrar es siempre más rápido: lo es en la consulta, no en la carga.'],
    assess: ['Pida que expliquen con sus palabras por qué dos rutas distintas dan la misma cifra en la misma instantánea.'],
  },
  2: {
    minutes: 25,
    prepare: ['Repase la matriz de capacidades: filtro, proyección, agregación, join y operadores admitidos.', 'Ubique las columnas personales del CRM; se retomarán en el capítulo de seguridad.'],
    steps: ['Recorra las cuatro fuentes y lea su motor simulado, su esquema y su versión.', 'Compare los nombres de columna del ERP con los canónicos.', 'Deduzca con el grupo qué se puede delegar a cada conector antes de ver el plan.'],
    discuss: ['¿Qué significa que un conector «solo filtre por igualdad»?', '¿Quién es dueño del esquema canónico y qué pasa cuando una fuente cambia un nombre de columna?'],
    pitfalls: ['Suponer que todas las fuentes SQL son equivalentes.', 'Confundir capacidad declarada con capacidad correcta (se verá en el capítulo 6).'],
    assess: ['Dé una consulta nueva y pida que predigan qué operadores se delegarían y a qué fuente.'],
  },
  3: {
    minutes: 20,
    prepare: ['Prepare la idea de las dos fases: lo que ocurre en la carga y lo que ocurre en la consulta.'],
    steps: ['Avance hasta el final de la carga y observe los bytes que cruzan la red.', 'Siga la consulta sobre el DWH: ya no toca las fuentes.', 'Abra las métricas y separe lo observado de lo estimado.'],
    discuss: ['¿Cuándo es razonable pagar la carga completa?', '¿Qué decisión de negocio tolera datos de la última sincronización?'],
    pitfalls: ['Creer que la copia es una «réplica en vivo».', 'Olvidar el costo de almacenar y mantener la copia.'],
    assess: ['Pida que ubiquen en el diagrama dónde está el riesgo de datos viejos.'],
  },
  4: {
    minutes: 25,
    prepare: ['Decida si mostrará primero la variante con delegación o la que no delega.'],
    steps: ['Ejecute la federación con delegación y localice los operadores que corren en cada fuente.', 'Repita sin delegación y compare bytes y operadores del motor federado.', 'Use el conmutador LEFT/INNER para explicar la fila sin correspondencia.'],
    discuss: ['¿Quién ejecuta el trabajo cuando se delega: la fuente o el motor?', '¿Qué riesgo tiene cargar a la fuente operativa con consultas analíticas?'],
    pitfalls: ['Interpretar la diferencia LEFT/INNER como un error del motor.', 'Creer que delegar más siempre es mejor.'],
    assess: ['Pida que justifiquen, con una cifra, qué variante enviaría menos bytes.'],
  },
  5: {
    minutes: 25,
    prepare: ['Recuerde que el EXPLAIN es ilustrativo: no es la salida de un motor real.'],
    steps: ['Lea el plan lógico y pida al grupo que prediga el físico.', 'Pulse un nodo del plan físico y siga su línea del EXPLAIN.', 'Lea las decisiones del planificador y busque la capacidad que falta.'],
    discuss: ['¿Qué parte del plan puede cambiar sin que cambie el resultado?', '¿Por qué conviene que el planificador deje constancia de sus decisiones?'],
    pitfalls: ['Confundir plan lógico y físico.', 'Pensar que el plan es fijo: depende de las capacidades declaradas.'],
    assess: ['Pida que expliquen una decisión del planificador citando la fuente y la capacidad.'],
  },
  6: {
    minutes: 30,
    prepare: ['Prepare dos selectividades contrastantes para el laboratorio.', 'Separe en la clase dos ideas: «el conector lo admite» y «es seguro delegarlo».'],
    steps: ['Compare sin delegación y con filtro delegado: el resultado es el mismo, cambian las filas transferidas.', 'Mueva la selectividad hasta 100 % y observe que el ahorro desaparece.', 'Pase a «Semántica distinta» y compare el plan correcto con la delegación insegura.'],
    discuss: ['¿Quién decide cuándo una comparación de texto es la misma?', '¿Por qué existe una configuración insegura en un simulador?'],
    pitfalls: ['Creer que si el conector admite el operador, delegarlo no cambia el resultado.', 'Atribuir la diferencia a datos sucios y no a la semántica de comparación.'],
    assess: ['Pida que señalen qué grupo aparece de más en la variante insegura y por qué.'],
  },
  7: {
    minutes: 25,
    prepare: ['Recuerde qué funciones se pueden combinar a partir de parciales y cuáles no.'],
    steps: ['Con AVG, observe cómo la fuente devuelve suma y conteo.', 'Con COUNT DISTINCT, observe que el planificador no delega.', 'Observe que el ERP no agrega: su parcial corre en el motor.'],
    discuss: ['¿Por qué sumar conteos distintos parciales cuenta dos veces?', '¿Cuándo delegar la agregación puede mover más bytes que no hacerlo?'],
    pitfalls: ['Creer que toda agregación se puede repartir.', 'Suponer que delegar siempre ahorra bytes.'],
    assess: ['Dé una función de agregación nueva y pida que decidan si se puede combinar.'],
  },
  8: {
    minutes: 30,
    prepare: ['Elija un caso donde las claves se repitan y otro donde haya claves nulas.'],
    steps: ['Cambie la estrategia en el escenario base: las filas no cambian, los bytes sí.', 'Pase a muchos a muchos y observe la multiplicación de filas.', 'Pruebe el caso de tipos incompatibles y lea el error.'],
    discuss: ['¿Cuándo conviene mover la tabla pequeña?', '¿Por qué una clave nula nunca empareja?'],
    pitfalls: ['Pensar que el join es una operación de una sola forma.', 'No distinguir cardinalidad de número de filas.'],
    assess: ['Pida que elijan una estrategia para un caso nuevo y la justifiquen con las cardinalidades.'],
  },
  9: {
    minutes: 25,
    prepare: ['Aclare que los instantes son del reloj simulado.'],
    steps: ['Empiece por la instantánea integrada anterior y lea la tabla de versiones.', 'Pase a lecturas de versiones diferentes y discuta por qué la combinación no es consistente.', 'Compare con la instantánea consistente.'],
    discuss: ['¿Qué instante de reloj sería «ahora» si cada fuente se lee cuando responde?', '¿Quién gana si dos rutas difieren y ambas son correctas?'],
    pitfalls: ['Tomar toda diferencia entre rutas como un defecto.', 'Creer que la federación siempre devuelve lo mismo que el DWH.'],
    assess: ['Pida que expliquen la diferencia entre dos cifras usando solo las versiones leídas.'],
  },
  10: {
    minutes: 30,
    prepare: ['Prepare el cambio de t = 60 s en el ERP como hilo conductor.'],
    steps: ['Con TTL, ubique el acierto con datos viejos.', 'Cambie a TTL con invalidación y compare.', 'Observe que el gestor falla la caché aunque el analista ya la llenó.', 'Compare las tres materializaciones.'],
    discuss: ['¿Qué TTL es aceptable para este informe y quién decide?', '¿Por qué la clave incluye la autorización?'],
    pitfalls: ['Creer que un acierto siempre es un dato actual.', 'Olvidar que la caché es otro lugar donde viven datos sensibles.'],
    assess: ['Pida que predigan el resultado de la solicitud siguiente en la línea de tiempo antes de verla.'],
  },
  11: {
    minutes: 30,
    prepare: ['Tenga clara la diferencia entre observado, estimado y supuesto.', 'Recuerde que las unidades son ilustrativas, no tarifas de un proveedor.'],
    steps: ['Señale las tres etiquetas y lea cada bloque.', 'Cambie el número de consultas y observe el cruce de costos.', 'Pida un valor fuera de rango y lea el aceptado.'],
    discuss: ['¿Qué parte del costo es de quien configura y no del sistema?', '¿Cuánto cambia la conclusión si cambia un precio supuesto?'],
    pitfalls: ['Presentar un costo estimado como medición.', 'Olvidar que el resultado depende del horizonte elegido.'],
    assess: ['Pida que identifiquen, en una cifra de costo, qué parte es observada y cuál es supuesta.'],
  },
  12: {
    minutes: 25,
    prepare: ['Decida con anticipación qué política defendería el grupo para una consulta de negocio.'],
    steps: ['Marque el ERP como caído y compare «Fallar» con «Parcial».', 'Marque el CRM y observe que no hay parcial posible.', 'Use el incidente de reintento y lea la latencia.'],
    discuss: ['¿Cuándo es honesto publicar un resultado parcial?', '¿Qué decisión se tomaría con un total que silenciosamente omite una fuente?'],
    pitfalls: ['Tratar un fallo como «cero filas».', 'Publicar un parcial sin su marca de completitud.'],
    assess: ['Pida que redacten el aviso que acompañaría a un resultado parcial.'],
  },
  13: {
    minutes: 30,
    prepare: ['Recuerde que el modelo es educativo y local: no es una implementación de seguridad empresarial.', 'Tenga presente la lista de columnas personales del capítulo 2.'],
    steps: ['Pida las ventas con el rol de analista y luego con el del gestor: lea el filtro y el join que añadió la política.', 'Pida el detalle de clientes con los cuatro roles.', 'Cambie de variante (delegación, copia) y compruebe que el resultado del gestor no cambia.', 'Lea la caché: el gestor no recibe lo que guardó el analista.'],
    discuss: ['¿Por qué la política se evalúa antes de planificar?', '¿Qué otras capas, además de la pantalla, deberían aplicar el enmascaramiento?', '¿Cuándo el motor federado se vuelve un punto de exposición?'],
    pitfalls: ['Creer que una optimización puede saltarse un permiso porque «ya está en caché».', 'Pensar que enmascarar es cosa de la interfaz.'],
    assess: ['Pida que expliquen por qué la clave de caché incluye el contexto de autorización con un ejemplo.'],
  },
  14: {
    minutes: 25,
    prepare: ['Tenga en mente tres preguntas de un auditor: ¿de qué registros?, ¿qué los transformó?, ¿qué versión?'],
    steps: ['Elija Bogotá y ventas: lea procedencia, ejecución y versiones.', 'Elija «Sin correspondencia» y siga el registro sin pareja.', 'Active el cambio del CRM y compare federación e integración.'],
    discuss: ['¿Qué parte del linaje perdería si solo guardara el nombre de las tablas?', '¿Cómo se defendería una cifra ante una auditoría?'],
    pitfalls: ['Confundir linaje con lista de tablas.', 'Creer que el linaje refleja siempre el estado actual de las fuentes.'],
    assess: ['Pida que rastreen una cifra distinta y comprueben la marca de reconstrucción.'],
  },
  15: {
    minutes: 30,
    prepare: ['Prepare un criterio por grupo para que cada uno defienda una combinación distinta.'],
    steps: ['Recorra los cinco criterios y observe la opción marcada.', 'Compare las dos materializaciones y relacione con qué cambia en el escenario.', 'Pida que cada grupo defienda una opción con dos cifras de la tabla y una que la tabla no tiene.'],
    discuss: ['¿Qué cifra falta en la tabla para decidir de verdad?', '¿Qué cambia si lo volátil es la dimensión y no los hechos?'],
    pitfalls: ['Buscar «la mejor» arquitectura sin fijar un criterio.', 'Leer «—» como cero.'],
    assess: ['Evalúe la justificación: debe citar un criterio, una cifra y una limitación.'],
  },
  16: {
    minutes: 35,
    prepare: ['Pida a cada pareja que escriba su predicción en papel antes de tocar el simulador.', 'Fije una semilla común para comparar resultados entre parejas.'],
    steps: ['Registre la predicción y ejecute.', 'Pida un valor fuera de rango y lea el aceptado.', 'Repita con los mismos parámetros y compruebe que el resultado es idéntico.', 'Cambie solo la semilla y observe qué cambia.'],
    discuss: ['¿Qué parte de su predicción fue aritmética y cuál fue intuición?', '¿Qué parámetro movería primero para romper su propia conclusión?'],
    pitfalls: ['Cambiar un parámetro después de registrar la predicción (invalida el registro).', 'Predecir con los valores solicitados y no con los aceptados.'],
    assess: ['Compare la predicción con el resultado y pida una explicación de cada diferencia.'],
  },
};
