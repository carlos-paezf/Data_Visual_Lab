# ETL vs. ELT: limitaciones

Lo que el simulador no hace, simplifica o no ha verificado. Complementa
[limitaciones-y-evolucion.md](../limitaciones-y-evolucion.md), que cubre la plataforma.

## Del modelo

- **No es un motor de datos.** Las «operaciones» son funciones puras sobre tablas en memoria. Los pasos son
  lógicos: no miden tiempo ni rendimiento, y ETL y ELT recorren siempre la misma secuencia.
- **El código no se ejecuta.** Los listados de pandas y SQL (PostgreSQL) son ilustrativos y están alineados a mano
  con cada operación del motor. `FORMATO_MILES` y los conectores son seudocódigo. No se ejecuta código del usuario.
- **Mismas reglas en las dos tuberías.** El simulador enseña dónde y cuándo se transforma, no qué herramienta
  es mejor. Un motor real puede diferir en semántica (tipos, intercalación, nulos).
- **Segunda ejecución.** Reutiliza el lote ya transformado por la primera (las reglas son determinísticas) y
  muestra el efecto de volver a cargarlo. No vuelve a animar la extracción ni la transformación.
- **Fallo de carga parcial.** Modela una carga por lotes sin transacción (se escribe la mitad). Una sola sentencia
  SQL en PostgreSQL es atómica; el caso atómico se ofrece como variante.
- **MERGE.** Un lote con la clave repetida se rechaza entero. El comportamiento exacto de un motor real depende de
  si la clave existe ya en el destino y de sus restricciones.
- **Extracción.** El capítulo 3 usa un modelo pequeño aparte (dos días, pocos cambios): no simula un sistema de
  Change Data Capture, ni la retención del log, ni la instantánea inicial, ni actualizaciones que no tocan la marca
  de tiempo, ni el borrado lógico.
- **Duplicado contradictorio.** «Prevalece el último» se decide por el orden del identificador de origen, no por
  una marca de actualización.
- **Costos.** Unidades de costo definidas por el usuario, no precios. El almacenamiento se calcula con el volumen
  al final de la ejecución y excluye la cuarentena. Sirve para ver qué parámetro invierte la comparación.
- **Dato personal.** Un correo ficticio en el catálogo, con tres controles (sin control, enmascarar, no cargar).
  No modela permisos por usuario, cifrado ni retención legal.
- **Métricas.** Describen esta ejecución; no hay métrica de exactitud (no existe una verdad externa con la que
  comparar) ni índice global de calidad.

## De la interfaz

- **Panel del docente superpuesto.** En casi todas las resoluciones se superpone al escenario y tapa parte de los
  carriles y de la vista (política del armazón compartido). Se cierra con `D` o `Esc`.
- **Maquetación compacta (hasta 1899×999).** Con una vista distinta de Operación los carriles se resumen en una
  línea por tubería; las fichas de registro se ven en la vista Operación. El objetivo del capítulo no cabe en la
  cabecera y el título puede truncarse.
- **Lotes grandes.** A partir de 24 registros por nodo el diagrama muestra recuentos. Las vistas listan 50 filas y
  los desplegables 200 registros; el resto se consulta en Tablas, con filtro y paginación.
- **Evaluación.** El candado oculta explicaciones, veredictos, clasificaciones y remedios. No oculta los datos del
  simulador (filas, recuentos, código de la variante): quien avance la reproducción verá el resultado. La
  variante se anonimiza en la cabecera, pero el código y las tablas pueden delatarla. Es un apoyo para la clase,
  no un examen a prueba de trampas (mismo modelo de amenazas que la plataforma). El identificador de la regla
  incumplida (`REQUIRED`, `DATE_VALID`…) sigue visible: es el dato de auditoría; se ocultan su enunciado, el valor
  esperado y el remedio.
- **Generador del laboratorio.** El tope de 2.000 se aplica al lote total: al máximo, subir la probabilidad de
  duplicados sustituye registros base por copias y renumera los identificadores `R…`.
- **Bitácora de auditoría.** Registra la opción pedida, no el valor saneado que finalmente se aplica.
- **Preguntas que exigen Laboratorio.** Algunas demostraciones comparan configuraciones que no son variantes del
  capítulo (lo indica el campo «demostración»). La variante «ETL sin staging» del capítulo 13 da las mismas cifras
  de costo que la variante por defecto. El incidente «archivo incompleto» no tiene pregunta asociada.
- **Atajo V** («vista siguiente»), previsto en la especificación inicial: no implementado.
- **Sin persistencia.** Capítulo, variante, opciones, correcciones y bitácora se pierden al recargar. La bitácora
  conserva las últimas 200 entradas.
- **Reglas derivadas en componentes.** Algunas lecturas del estado (qué zona tiene datos, qué registros están
  apartados) se derivan en los componentes; no calculan resultados, pero deberían ser selectores del dominio.

## De rendimiento

- Capacidad oficial: 2.000 registros por ejecución. No se ha medido por encima, ni con CPU limitada, ni en
  equipos de aula. Detalle en [benchmarks.md](benchmarks.md).

## Entornos y accesibilidad no verificados

- **Firefox**: no se ha probado (el navegador de pruebas no arranca en el equipo de desarrollo). Limitación aceptada.
- **Lectores de pantalla reales** (NVDA, JAWS, VoiceOver): no probados. axe-core no detecta infracciones WCAG A/AA
  en los estados auditados, lo que no equivale a una declaración de conformidad.
- **Teclado**: hay pruebas automáticas de los atajos y del foco de los paneles; no hay un recorrido manual completo
  de las trece vistas.
- **Proyección real en aula**: verificado por capturas a 1280×720, 1366×768 y 1920×1080 (además de 2560×1440 y
  3840×2160), no con un proyector.
- Zoom del navegador al 200 % y modos de alto contraste del sistema: no verificados.
