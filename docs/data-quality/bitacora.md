# Bitácora de avance — Fase 4: Data Quality & Integrity

Base: commit `badd618` (cierre de la Fase 3). Estado: **cerrada con GO CONDICIONAL** (ver `hallazgos.md`).

## Asignación real de modelos

- **Opus 5.5** (sesión principal): dirección técnica, especificación, núcleo del dominio (reglas, motor, métricas,
  índice, remediación, integridad, causa raíz y gobernanza), correcciones de dominio, integración, verificación
  del gate de la Fase 3, documentación, benchmarks y commits.
- **Sonnet** (subagentes): perfilamiento, ML, generador e interfaz completa (bloques B a E), cuatro revisiones
  independientes y dos verificaciones focalizadas.
- Todas las asignaciones se pudieron configurar. Ninguna corrección se dio por verificada solo con su autor.

## Commits

| Commit | Contenido | Autor principal |
|---|---|---|
| `003b86b`, `95bed85` | Especificación; dominio base; perfilamiento; ML | Opus / Sonnet |
| `49f33f0`, `4b70f9b` | Índice, propósitos, remediación; integridad, causa raíz, gobernanza, generador | Opus / Sonnet |
| `35f4d64`, `7827037`, `5ef32be` | Gate de la Fase 3 (candado de ETL) y veredicto documental | Opus |
| `44d2875`, `06ffd5c`, `24aea14`, `6e43c81`, `0d000b7` | Interfaz: matriz, capítulos 1–16, capturas | Sonnet (integración Opus) |
| `1cbac02`, `65622df` | Benchmark del dominio; glosario | Opus |
| `1325e85` | Correcciones de ciencia de datos (DS) | Opus |
| `9744f7b`, `1235b8d` | Correcciones de dominio y QA; residuos de V5 | Opus |
| `96a0f82`, `cd03415` | Documentación y especificación | Opus |
| `5571576` | Interfaz: candado sin fugas y correcciones FE/QA | Sonnet (integración y FE-09 Opus) |
| (cierre) | QA-11, axe en 5 resoluciones, benchmark de UI, guarda entre simuladores, documentación general | Opus |

## Decisiones y dudas resueltas

- `compareDetections` usa solo las 7 reglas base: es un límite documentado.
- Los ajustes del generador (entrada, capacidad y redondeo) se muestran en la interfaz.
- El ML se limita a 10.000 filas (QA-09) para no bloquear la interfaz.
- FE-16: las cabeceras de la matriz siguen siendo paradas de tabulación, porque son botones.
- FE-12 queda pendiente: requiere probar la proyección en el aula.
