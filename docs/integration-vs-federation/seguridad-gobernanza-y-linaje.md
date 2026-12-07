# Seguridad, gobernanza y linaje

> Seguridad **educativa y local**. No es una implementación de seguridad empresarial ni se debe usar como tal.

## Políticas (`security.ts`)

| Rol | Agregados de ventas | Registros individuales con datos personales | Filtro por fila |
|---|---|---|---|
| Analista comercial | Sí | No («solo autorizado para ventas agregadas») | — |
| Gestor regional (Bogotá) | Sí | No | `city = Bogotá` + INNER JOIN |
| Auditoría | Sí | Sí, con nombre y correo **enmascarados** | — |
| Administrador de datos | Sí | Sí | — |

- **Clasificación**: name y email son datos personales; amount y valor, confidenciales; el resto, internos.
- **Retención**: declarada como metadato. El simulador no borra datos por tiempo.
- **Cifrado**: como concepto, en el punto de control de la fuente.
- **Auditoría**: cada solicitud, autorizada o denegada, genera una entrada con instante, usuario, rol y políticas.
- **Revocación**: a partir del instante de revocación se deniega todo, también lo que esté en caché.
- **Responsabilidad**: cada punto de control tiene su función (`ENFORCEMENT_POINTS`):
  - fuente;
  - conector;
  - motor federado;
  - repositorio integrado;
  - caché;
  - resultado.

## Por qué ninguna optimización salta las políticas

- Las políticas se evalúan **antes** de planificar. El filtro por fila se inyecta en la consulta (`dimFilter`) y el
  planificador lo aplica siempre: en origen si se puede delegar, en el motor si no.
- La caché incluye el contexto de autorización en la clave y vuelve a autorizar al leer.
- Hay una prueba para cada combinación de estrategia × delegación con el rol de gestor.

## Exposición del motor federado

Sin minimización (proyección), el motor federado recibe nombres y correos del CRM aunque el resultado final no los
muestre. `exposureOf` lista esas columnas personales presentes fuera de la fuente. Con proyección delegada, la lista
queda vacía.

Límite del caso «solo agregados»: el grupo «Sin correspondencia» tiene una sola transacción, así que el agregado
revela un importe individual. La supresión de grupos pequeños (k-anonimato) se discute en la guía, pero no se aplica.

## Linaje (`lineage.ts`)

Para una celda del resultado:
- **procedencia**: registros de hechos que contribuyen y la fila de la dimensión con que se emparejaron;
- **ejecución**: los operadores del plan, su ubicación y si se delegaron;
- **versión**: tablas, versiones, instante de lectura y de modificación.

También se informan las fuentes excluidas, el estado de completitud y el momento de evaluación. La celda «se
reconstruye» si el conteo y la suma de las contribuciones la igualan.

Ejemplo: Bogotá 175.000 ← T001 (100.000) + T003 (75.000), ambas con C01 → Bogotá (CRM v1).

Si el CRM cambia de versión (C02 se muda a Bogotá), la procedencia incluye T002 y la versión 2 del CRM: el cambio de
agrupación queda explicado.
