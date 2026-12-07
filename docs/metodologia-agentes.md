# Metodología de trabajo con agentes (Opus–Sonnet–Haiku)

Protocolo vigente desde la Fase 6. Sustituye la dependencia de memorias externas: el repositorio (documentos,
historial Git y pruebas) es la fuente de verdad. Cada fase mantiene su bitácora en `docs/<simulador>/bitacora.md`
con el estado recuperable.

## Roles

| Rol | Modelo | Responsabilidad | No hace |
|---|---|---|---|
| Director técnico | Opus (sesión principal) | Objetivos, arquitectura, modelo de dominio, contratos, invariantes, riesgos, planes, criterios de aceptación, causa raíz de defectos complejos, validación técnica, integración, commits y veredicto | Codificación convencional (solo por excepción registrada en la bitácora); lecturas masivas o tareas mecánicas |
| Ingeniero senior | Sonnet | Implementa dominio, motores, interfaz, pruebas y documentación técnica según el plan. Resuelve defectos convencionales dentro del plan | Ampliar el alcance; cambiar la estrategia sin informar a Opus |
| Analista operativo | Haiku | Inventarios, lectura y resumen de documentos y código, referencias, recuento de pruebas, logs, enlaces, matrices de evidencias | Decisiones de arquitectura, invariantes, funcionalidades críticas, aceptación de hallazgos altos o críticos, veredictos |
| Revisor independiente | Sonnet (u Opus para casos adversariales complejos), distinto del implementador | Revisiones especializadas y verificación posterior de correcciones críticas y altas | Revisar su propio trabajo |

Escalamiento: director del proyecto → Opus → Sonnet y Haiku. Solo Opus eleva al director: cambios de alcance,
contradicciones irreconciliables, cambios arquitectónicos de alto impacto, riesgo de pérdida de información,
dependencias externas, publicación del repositorio, cambios del objetivo pedagógico y bloqueos reales.

## Flujo por funcionalidad

1. **Análisis** (Haiku): evidencias del código y la documentación.
2. **Planificación** (Opus): objetivo, alcance, archivos, contratos, invariantes, casos límite, pruebas y criterios.
3. **Implementación** (Sonnet): código y pruebas.
4. **Verificación dirigida** (Sonnet; Haiku recopila).
5. **Validación técnica** (Opus): inspecciona el diff, no solo el resumen, cuando hay decisiones críticas.
6. **Integración** solo si se cumplen los criterios.
7. **Registro**: bitácora y commit local coherente. La publicación (`git push`) requiere autorización del director.

## Defectos

Haiku recopila; Opus determina la causa raíz o una hipótesis verificable y el plan; Sonnet corrige y añade una
prueba de regresión; Opus valida; un revisor independiente verifica si la severidad lo exige. Prohibido: cambios
aleatorios para que una prueba pase, aumentar tiempos de espera sin causa, relajar aserciones. Se distingue defecto
del producto, defecto de prueba, inestabilidad, fallo del entorno y requisito mal interpretado.

## Paralelismo

Tareas paralelas solo con archivos disjuntos y propietario temporal. Los agentes no hacen commits: integra y
registra Opus. Cuando el entorno no permite confirmar el modelo de un agente, la bitácora lo indica.

## Registro de modelos

La bitácora anota para cada tarea delegada el modelo **solicitado** al lanzar el agente. El entorno (Claude Code,
herramienta Agent con parámetro `model`) no devuelve una confirmación independiente del modelo efectivo; por eso se
registra como «solicitado», no como «confirmado».
