# Limitaciones · Integración vs. Federación

Límites conocidos y aceptados del cuarto simulador. Cada uno indica su origen (hallazgo de revisión o decisión de
diseño) y por qué no se corrige en esta fase.

## Del modelo

- **No hay motor SQL.** La consulta es un `Query` tipado. El SQL, el pandas y el EXPLAIN que se muestran son
  ilustrativos y lo dicen en su primera línea. No se interpreta texto ni se usa `eval`.
- **La latencia es una estimación.** Se calcula sobre el camino crítico del plan. Bytes y filas sí los cuenta el motor;
  la latencia no se mide. Los precios de costos son supuestos configurables, no tarifas de un proveedor.
- **La agregación parcial usa una sola clave** (R1-01). Si la consulta agrupa por una columna de hechos distinta de la
  clave del join, el planificador no delega la agregación y lo explica, en lugar de modelar claves compuestas.
- **Un único predicado por nivel.** El modelo admite un filtro de hechos y un filtro de dimensión. Por eso la política
  por fila del gestor regional deniega una consulta que trae su propio filtro de dimensión (R2-10), en vez de
  combinarlos.
- **La materialización modela vigencia, no acceso** (R2-02). La autorización se aplica a la entrada de la consulta
  (`secureExecute`) y la caché la incluye en su clave; `simulateMaterialization` no vuelve a autorizar.
- **Los totales de una ejecución fallida** (R2-11) suman 0 en `totalsOf`. Ningún llamador los publica: el indicador y
  las vistas comprueban antes el estado de la ejecución.
- **La seguridad es educativa y local.** Roles, clasificación, enmascaramiento y auditoría son simulados. No es una
  implementación de seguridad empresarial ni usa credenciales.

## De la plataforma

- **Las preguntas no registran la predicción del estudiante** (R3-07). `QuestionCard` muestra la pregunta y revela
  la respuesta. Registrar y comparar la predicción solo existe en el laboratorio (capítulo 16). Es una limitación del
  núcleo compartido, común a los cuatro simuladores.
- **El candado de evaluación es pedagógico** (R4-14). Se guarda en `sessionStorage` y oculta conclusiones en la
  interfaz. No protege contra quien inspeccione el código o el almacenamiento del navegador.
- **Firefox no se prueba.** En este equipo el Firefox de Playwright no arranca. Las E2E corren en Chromium y WebKit.

## De la medición

- Los benchmarks son locales, en un único equipo, e indicativos ([benchmarks.md](benchmarks.md)).
