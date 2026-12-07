# Limitaciones — Data Quality & Integrity

WCAG 2.2 AA es un objetivo: las pruebas automáticas (axe) no bastan para declarar conformidad.

## Modelo y contenido

- Datos 100 % sintéticos de una empresa ficticia (COP, `example.invalid`). No representan una organización real.
- El código Python, Pandas, SQL y Pandera es **ilustrativo** y sincronizado por línea activa: el simulador calcula
  con su propio dominio TypeScript; no ejecuta ese código.
- Las reglas usan un conjunto cerrado de operadores; no hay editor de reglas, `eval` ni SQL del usuario.
- Los roles de gobernanza son genéricos; no hay RACI completo ni flujos de aprobación multinivel.
- Integridad sin transacciones, concurrencia ni restricciones diferidas.
- La causa raíz es una cadena preparada y medida; el simulador no descubre causas por sí mismo. La migración y la
  decisión de negocio se rotulan como hipótesis.
- La comparación con la verdad de referencia usa las 7 reglas base; reglas ajenas al manifiesto contarían como FP.
- ML: regresión logística didáctica, una partición 70/30, sin validación cruzada ni intervalos de confianza. Las
  conclusiones del capítulo 14 dependen de la semilla (ver `ml.md`).
- El índice global es una convención docente (pesos y umbrales configurables), no un estándar.

## Interfaz y plataforma

- El candado de Evaluación es un **control pedagógico, no una medida de seguridad**. Un estudiante con
  herramientas de desarrollo puede borrar o reescribir la clave en `sessionStorage` (QA-10).
- Las etiquetas observables (estados en la matriz, `aria-label` de celdas) siguen visibles bajo candado porque son
  evidencia, no interpretación. La frontera entre evidencia y respuesta es una decisión docente (FE-07, QA-11).
- `prefers-reduced-motion` del sistema no inicializa el modo «Sin animación»; es código del núcleo compartido y
  queda como propuesta (FE-15). El botón manual sí lo reduce.
- El experimento de ML corre en el hilo principal: con 10.000 filas, cada cambio cuesta ~0,5–0,7 s (sin Worker).
- Firefox no está disponible en el entorno de pruebas: se verifican Chromium y WebKit.
- Lectores de pantalla reales no probados; solo DOM, roles y regiones vivas.
- `NumberField` está duplicado en ETL y Data Quality; extraerlo al núcleo es una propuesta (ARQ4-02).
