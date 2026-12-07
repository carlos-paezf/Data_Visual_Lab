# Versiones, consistencia, caché y materialización

## Versiones y vigencia (`freshness.ts`)

Cada tabla tiene versión y hora de modificación. Las fuentes cambian mediante un registro de cambios con instante
simulado (`ChangeEvent`); `stateAt(catalog, t)` reconstruye el estado sin mutar nada.

Para cada tabla leída se informa:
- hora de modificación en origen;
- hora de lectura (extracción en la integración, consulta en la federación);
- versión leída y versión vigente al consultar;
- antigüedad (consulta − lectura);
- marca de desactualizada.

| Variante | Estrategia | Lecturas | Resultado |
|---|---|---|---|
| Instantánea integrada anterior | Integración, carga t = 0 s, consulta t = 120 s | tienda v1 | 6 / 400.000 |
| Federada sin caché | Federación t = 120 s | tienda v2 | 7 / 460.000 |
| Integrada tras sincronizar | Carga t = 180 s | tienda v2 | 7 / 460.000 |
| Actualización simultánea | T007 y T008 en t = 60 s; carga t = 75 s | ambas nuevas | 8 / 490.000 |
| Actualización desfasada | T007 t = 60 s, T008 t = 90 s; carga t = 75 s | ERP viejo | 7 / 460.000 |
| Versiones diferentes | Tienda leída en t = 50 s, ERP en t = 100 s | combinación que nunca existió | 7 / 430.000 |
| Réplica atrasada | Réplica de la tienda con 90 s de retraso | tienda v1 | 6 / 400.000 |
| Instantánea consistente | Lecturas coordinadas en t = 120 s | todas vigentes | 8 / 490.000 |
| Sin coordinación global | Lecturas en t = 85, 95 y 110 s | — | 8 / 490.000, **sin garantía** de consistencia |

T008 (C03, 30.000) es un evento de las variantes, no del escenario base.

La consistencia global solo se afirma con coordinación explícita. Dos lecturas locales correctas, incluso
simultáneas, no forman por sí solas una instantánea global consistente.

## Caché (`cache.ts`)

- Reloj simulado; nunca el del computador.
- Clave = estructura completa de la consulta + estrategia + delegación + **contexto de autorización**. La entrada
  guarda las versiones leídas.
- Políticas:
  - `none`;
  - `ttl`: sirve hasta expirar, aunque haya versiones nuevas; esto se marca como «acierto desactualizado»;
  - `ttl-invalidate`: además, una versión nueva invalida la entrada.
- Al leer **se vuelve a autorizar**. Un usuario revocado recibe «denegada» aunque la entrada exista; otro rol tiene otra clave.
- Se informan aciertos, fallos, aciertos desactualizados, denegaciones, latencia y bytes totales.

## Materialización

| Modo | En cada refresco | En cada consulta | Riesgo |
|---|---|---|---|
| Ninguna | — | Federación completa | Costo por consulta |
| Parcial | Se materializan los hechos | El CRM se lee en vivo; solo viajan sus bytes | Versiones mezcladas |
| Completa | Se calcula el resultado | 0 bytes a las fuentes | Resultado tan viejo como el último refresco |

Materializar no es integrar: una vista materializada guarda un resultado, mientras que la integración construye un
repositorio con modelo propio.
