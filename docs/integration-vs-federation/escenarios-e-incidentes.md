# Escenarios e incidentes

## Escenario obligatorio

- Tienda: T001 C01 100.000 · T002 C02 50.000 · T003 C01 75.000.
- ERP: T004 C03 40.000 · T005 C99 80.000 · T006 C04 55.000.
- CRM: C01 Bogotá · C02 Medellín · C03 Cali · C04 Barranquilla.

| Ciudad | Transacciones | Ventas |
|---|---:|---:|
| Bogotá | 2 | 175.000 |
| Medellín | 1 | 50.000 |
| Cali | 1 | 40.000 |
| Barranquilla | 1 | 55.000 |
| Sin correspondencia (C99) | 1 | 80.000 |
| **Total** | **6** | **400.000** |

INNER JOIN: 5 / 320.000. La diferencia es T005 (C99), que el LEFT JOIN conserva y el INNER JOIN descarta. No es un
error: son dos preguntas distintas.

## Incidentes (`incidents.ts`)

Políticas:
- fallar;
- reintentar (máximo 3 intentos, 100 ms de espera);
- versión anterior autorizada;
- parcial identificado;
- excluir por política;
- cancelar;
- reprocesar.

El indicador siempre muestra la cifra **y** su estado: completo, PARCIAL, versión anterior, con exclusión, sin dato,
cancelado o denegado.

| # | Incidente | Políticas | Efecto por defecto |
|---|---|---|---|
| 1 | Fuente indisponible (ERP) | fallar, reintentar, versión anterior, parcial, excluir | Falla; parcial = 3 / 225.000 PARCIAL |
| 2 | Timeout (CRM > 200 ms) | fallar, reintentar, cancelar | Falla; no es «cero clientes» |
| 3 | Conector sin filtrado (ERP) | — | Mismo resultado, filtro en el motor, más bytes |
| 4 | Cambio de esquema (valor → importe) | fallar, versión anterior, reprocesar | Falla al planificar |
| 5 | Columna ausente (city) | fallar, versión anterior | Falla |
| 6 | Tipo incompatible (clave numérica) | fallar, reprocesar | Falla; sin conversión silenciosa |
| 7 | Clave duplicada (C01) | fallar, reprocesar | Validación previa la detecta; sin ella Bogotá = 4 / 350.000 |
| 8 | Registro sin correspondencia (C99) | — | LEFT conserva, INNER descarta |
| 9 | Fuente desactualizada | fallar, versión anterior, reprocesar | Copia de t = 0 s rotulada |
| 10 | Réplica atrasada (90 s) | fallar, versión anterior, reintentar | Se redirige a la primaria |
| 11 | Caché expirada | fallar, versión anterior, reprocesar | Se recalcula |
| 12 | Aumento de latencia (× 20) | cancelar, fallar | La estimación (≈ 640 ms) supera el presupuesto de 500 ms (`LATENCY_BUDGET_MS`) → cancelada o fallida, sin cifra |
| 13 | Reducción de ancho de banda | — | Mismo resultado; la delegación pesa más |
| 14 | Fallo de sincronización | fallar, versión anterior, reprocesar | Sigue la carga de t = 0 s |
| 15 | Revocación de permisos | fallar | Denegada; ninguna copia se sirve |
| 16 | Actualización durante la consulta | versión anterior, reintentar, fallar | Instantánea consistente del inicio |
| 17 | Reintento (fallo transitorio del ERP) | reintentar, fallar | Completo, 1 reintento contabilizado |
| 18 | Fallo de publicación de una materialización | fallar, versión anterior, reprocesar | Sigue publicada la anterior |
