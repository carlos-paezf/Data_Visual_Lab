# Escenarios

Definidos en `src/simulations/batch-vs-streaming/scenarios/index.ts`. Todos parten de la configuración base y cambian solo lo indicado.

## Configuración base (`introConfig`)

| Parámetro | Valor |
|---|---|
| Duración | 12 s |
| Batch | intervalo 5 s; arranque 200 ms; 150 ms por registro; commit 150 ms |
| Streaming | 0,5 s por evento; 1 consumidor; 1 partición; at-least-once |
| Deduplicación | activa |
| Destino idempotente | no |

Eventos:

| Id | Llegada | Monto (COP) | Canal |
|---|---|---|---|
| E01 | 1 s | 100.000 | web |
| E02 | 2 s | 50.000 | app |
| E03 | 4 s | 75.000 | marketplace |
| E04 | 6 s | 40.000 | web |
| E05 | 7 s | 80.000 | call-center |
| E06 | 9 s | 55.000 | app |

Total: $400.000. Batch: lote B1 (E01–E03) = $225.000, publicado en t = 5,8 s; lote B2 (E04–E06) = $175.000, publicado en t = 10,8 s. Streaming: cada evento publicado 0,5 s después de llegar.

## Variantes

| Escenario | Capítulos | Cambios |
|---|---|---|
| `microConfig` | 7 | Añade el carril Microbatch (intervalo 1 s) y desfasa las llegadas (1,3 · 2,4 · 4,1 · 6,3 · 7,6 · 9,2 s) para que se vea la espera hasta el disparo |
| `loadConfig` | 6 (variante) | 4 ev/s durante 10 s frente a un consumidor de 2 ev/s; semilla 7 |
| `pressureConfig` | 8 | Tasa 1 → 2 → 4 ev/s (tramos 0–6, 6–12, 12–20 s); capacidad 2 ev/s; semilla 11 |
| `windowsConfig` | 9 | 10 eventos en 16 s; ventanas tumbling de 3 s (sliding 3 s / 1,5 s y session con gap 2 s como variantes) |
| `eventTimeConfig` | 10 | E04 llega fuera de orden (ocurrió en 4 s, llega en 6 s); E08 llega tarde (ocurrió en 2,5 s, llega en 9 s); watermark con 1 s de retraso; allowed lateness 5 s; política: corregir |
| `faultConfig` | 11 | Interrupción del procesador en t = 4,45 s durante 2 s, con E03 en curso en Streaming |
| `labConfig` | 13 | 3 ev/s durante 12 s; semilla 42; 5 % de errores y 5 % de duplicados; Microbatch visible; todo editable |

## Parámetros del laboratorio

Definidos con sus límites en `src/simulations/batch-vs-streaming/params.ts`:

- **Carga**: tasa (1–100 ev/s), duración (5–60 s), semilla, probabilidad de error, de duplicados y de retraso, retraso máximo.
- **Batch**: intervalo (1–60 s), tamaño máximo de lote, Microbatch y su intervalo (0,2–5 s).
- **Streaming**: capacidad por consumidor, consumidores (1–8), particiones (1–8), buffer y política de desbordamiento.
- **Calidad y garantías**: garantía de entrega, deduplicación, destino idempotente.
- **Ventanas**: tipo, duración, desplazamiento, inactividad, semántica temporal, retraso del watermark, allowed lateness, política de tardíos.
