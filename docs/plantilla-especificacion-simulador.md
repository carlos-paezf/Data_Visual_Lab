# Especificación de simulador: «Título»

Plantilla. Copie este archivo a `docs/especificaciones/<id>.md` y complete todas las secciones. La numeración coincide
con [`simulation-development-standard.md`](simulation-development-standard.md). Escriba «No aplica» y el motivo cuando
una sección no corresponda; no la elimine.

| Campo | Valor |
|---|---|
| Identificador (`id` del catálogo) | `mi-simulador` |
| Título en español | |
| Término técnico en inglés | |
| Autor / responsable | |
| Revisores independientes | |
| Estado | borrador · en revisión · aprobada · implementada |
| Fecha | |

## 1. Objetivo pedagógico

- Objetivos generales (1–3), con verbo observable:
- Decisión profesional que ayuda a tomar:
- Relación con adquisición, gestión o gobernanza de datos:

| Capítulo | Objetivo observable | Evidencia en la simulación |
|---|---|---|
| 1 | | |

## 2. Prerrequisitos conceptuales

- Conocimientos previos supuestos:
- Simuladores previos recomendados:

| Término nuevo (español) | English Term | Definición breve | ¿Ya está en el glosario? |
|---|---|---|---|
| | | | |

## 3. Guion narrativo

| Capítulo | Pregunta inicial | Qué se muestra | Qué debe notar el estudiante | Conceptos nuevos (máx. 2) | Minutos |
|---|---|---|---|---|---|
| 1 | | | | | |

## 4. Escenarios

| Escenario | Entrada (semilla, volumen, patrón) | Parámetros que difieren entre alternativas | Resultado esperado | Criterio por el que resulta preferible cada alternativa |
|---|---|---|---|---|
| | | | | |

- Escenario en el que todas las alternativas fallan:
- Cómo se muestra al usuario cada diferencia de parámetros:

## 5. Modelo de dominio

- Entidades:
- Estados y transiciones válidas (incluya los terminales):
- Simplificaciones respecto de sistemas reales y dónde se declaran:

## 6. Contratos de datos

- Tipo de configuración:
- Tipo de entrada:
- Tipo de operación / paso:
- Tipo de resultado:
- Validación y rangos de cada parámetro editable:

| Parámetro | Tipo | Mínimo | Máximo | Valor por defecto | Efecto |
|---|---|---|---|---|---|
| | | | | | |

## 7. Modelo de ejecución

- Modelo elegido (eventos discretos, pasos, máquina de estados, cálculo directo, otro) y justificación:
- Infraestructura compartida que reutiliza (`kernel`, `ReplayHistory`, ninguna):
- Cómo se garantiza que saltar equivale a reproducir:
- Reproducción (`PlaybackController`): unidad de la posición lógica (ms simulados, paso, fila, estado), ¿hay tiempo
  simulado?, `createStepPlayback` o adaptador propio:
- Capacidades soportadas (reproducción automática, paso, retroceso, salto, reinicio, velocidades):
- Modos ofrecidos (presentación, exploración, laboratorio, evaluación) y qué cambia cada uno:
- Regiones del armazón que usa (escenario, explicación, panel lateral, métricas, panel del docente) y atajos propios:

## 8. Invariantes

| Invariante | Enunciado | Prueba que lo verifica |
|---|---|---|
| Conservación | | |
| Tiempo monótono | | |
| Determinismo | | |
| Salto = reproducción | | |
| | | |

## 9. Diseño visual

- Boceto del diagrama principal (imagen o descripción):
- Paneles secundarios y cuáles son plegables:
- Comportamiento en 1280×720 y en 3840×2160:

## 10. Semántica de colores

| Color (variable CSS) | Significado | Señal adicional que no depende del color |
|---|---|---|
| | | |

## 11. Animaciones

| Animación | Cambio de estado que explica | Comportamiento con movimiento reducido |
|---|---|---|
| | | |

- Umbral a partir del cual se usa la representación agregada:

## 12. Sincronización con código

- ¿Muestra código? Lenguaje o seudocódigo:
- Correspondencia operación → línea:
- Aviso de que el código es ilustrativo:

## 13. Explicaciones contextuales

| Tipo de operación | Qué / por qué | Antes → después | Condición evaluada o pendiente | Consecuencia | Nivel de profundidad |
|---|---|---|---|---|---|
| | | | | | |

## 14. Métricas

| Métrica | Definición | Unidad | Fórmula | Prueba independiente |
|---|---|---|---|---|
| | | | | |

## 15. Incidentes

| Incidente | Parámetros | Efecto esperado | Invariantes comprobados |
|---|---|---|---|
| | | | |

## 16. Preguntas formativas

| Capítulo | Pregunta | Respuesta | Justificación verificable en la simulación | Errores frecuentes |
|---|---|---|---|---|
| | | | | |

- Vistas revisadas para que no revelen respuestas en modo evaluación:

## 17. Accesibilidad

- Recorrido de teclado previsto:
- Alternativa textual del diagrama:
- Comprobaciones automáticas que se añadirán:
- Comprobaciones manuales previstas y las que no se podrán hacer:

## 18. Rendimiento

- Volumen máximo que se ofrecerá:
- Volúmenes que se medirán (motor e interfaz):
- Presupuesto: tiempo de cálculo, fotogramas por segundo, memoria:

## 19. Pruebas

| Tipo | Archivo previsto | Casos principales |
|---|---|---|
| Unitarias | | |
| Integración | | |
| Regresión | | |
| End-to-end | | |
| Resoluciones | | |
| Accesibilidad | | |
| Rendimiento | | |

- Navegadores en los que se ejecutará y los que quedarán sin verificar:

## 20. Criterios de aceptación

- [ ] Especificación completa y coincidente con lo implementado.
- [ ] Puntos 1–19 cumplidos o excepción justificada.
- [ ] Pruebas ejecutadas y aprobadas; las no ejecutables, documentadas.
- [ ] Revisión independiente (rigor conceptual, pedagogía, accesibilidad) con hallazgos registrados.
- [ ] Guía docente, glosario y limitaciones actualizados.
- [ ] Sin red, backend, IA en ejecución ni dependencias no autorizadas; la compilación cumple la CSP.

## Limitaciones conocidas y decisiones abiertas

-
