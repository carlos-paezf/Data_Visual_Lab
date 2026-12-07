# ETL vs. ELT: pruebas

Cierre de la Fase 3, 6 de diciembre de 2026, Windows 11. Las cifras globales y la regresión de Batch vs. Streaming
están en [../pruebas.md](../pruebas.md).

## Cómo ejecutarlas

```powershell
npx vitest run tests/etl-domain.test.ts tests/etl-module.test.ts
```

```powershell
npx playwright test e2e/etl.spec.ts e2e/etl-layout.spec.ts --project=chromium --project=webkit
```

Playwright levanta el servidor de desarrollo si no está activo. Los benchmarks se describen en
[benchmarks.md](benchmarks.md).

## Matriz

| Tipo | Archivo | Casos | Resultado |
|---|---|---:|---|
| Dominio (motor, reglas, JOIN, carga, linaje, métricas, costos, generador) | `tests/etl-domain.test.ts` | 68 | 68/68 |
| Módulo (almacén, reproducción, contenidos, capacidad, candado de Evaluación) | `tests/etl-module.test.ts` | 28 | 28/28 |
| Arquitectura (sin importaciones entre simuladores, CSS bajo la raíz del módulo) | `tests/extensibility.test.ts` | compartida | en verde |
| Flujo, vistas, modos, laboratorio, aislamiento, axe-core | `e2e/etl.spec.ts` | 62 | Chromium y WebKit |
| Maquetación: 7 resoluciones × 6 estados | `e2e/etl-layout.spec.ts` | 42 | Chromium y WebKit |

## Qué cubre cada grupo

- **Escenario base.** 8 adquiridos, 4 publicados (T001, T002, T003, T007), 3 en cuarentena, 1 duplicado, $280.000,
  promedio $70.000, ciudades y zona Raw con 8; ETL y ELT coinciden paso a paso en el resultado.
- **Propiedades.** Conservación de registros en todos los estados, determinismo (misma semilla, misma traza),
  retroceso y salto equivalentes a reproducir desde el inicio, y posición siempre válida tras cambiar el escenario.
- **Carga e idempotencia.** MERGE, APPEND, OVERWRITE e INSERT con segunda ejecución, fallo atómico y no atómico,
  reintento, puerta de salida y clave repetida en el lote.
- **Incidentes.** Cada uno de los 15 tiene un efecto real y mantiene los invariantes, también combinados.
- **Entradas hostiles.** Opciones, correcciones, decisiones e incidentes inexistentes o mal formados se rechazan
  o se sanean; los valores del laboratorio se tratan como datos y nunca se evalúan.
- **Capacidad.** 2.000 registros: generación, comparación y linaje dentro del presupuesto medido.
- **Evaluación.** Con candado, ninguna vista muestra veredictos, clasificaciones, remedios ni la nota del motor
  (render de Carga y Operación en todos los pasos de seis escenarios; Linaje e inspector por E2E); la sesión de
  evaluación es propia del módulo y no afecta a Batch vs. Streaming.
- **Accesibilidad automatizada.** axe-core (WCAG 2.0/2.1/2.2 A y AA) sobre los estados principales: 0 infracciones.
  Además: foco, atajos, nombres accesibles, estados no dependientes solo del color.
- **Maquetación.** 1280×720, 1366×768, 1536×864, 1600×900, 1920×1080, 2560×1440 y 3840×2160, en seis estados (base,
  presentación, todos los paneles, fuente máxima, linaje y laboratorio con 2.000 registros): sin desbordes ni
  solapamientos de las regiones del armazón. Capturas en `docs/capturas/etl-vs-elt/resoluciones/`.

## Lo que no se probó

- Firefox (limitación aceptada), lectores de pantalla reales y un recorrido manual completo con teclado.
- Proyector físico y equipos de aula.
- Más de 2.000 registros, CPU limitada y sesiones largas.
- El render exhaustivo del candado no cubre vistas que dependen de la selección del almacén (Linaje, inspector):
  esas se comprueban con casos E2E concretos, no en todos los pasos.
- axe-core no equivale a una declaración de conformidad con WCAG.
