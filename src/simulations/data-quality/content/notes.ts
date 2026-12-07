/** Guion sugerido para el docente, por capítulo. */
export const NOTES: Readonly<Record<number, readonly string[]>> = {
  1: [
    'Antes de reproducir, pida una predicción: ¿cuántos de los diez registros pasarán todas las reglas?',
    'Avance regla por regla y detenga la reproducción en UNQ-01 y ACC-01: son las reglas con más lección (precedencia y cobertura).',
    'Cierre con la vista «Indicadores»: contraste incidencias (7) con registros afectados (6) y resultado con cobertura.',
    'Pregunte qué diría un directivo ante «casi todo está al 90 %» y conecte con las reglas bloqueantes.',
  ],
  10: [
    'Empiece con «Por regla» para recordar el escenario y pase a «Por celda»: el motor inspecciona un par registro–regla por paso.',
    'Use la banda de operación: entrada, condición, valor observado, resultado, evidencia e impacto en la métrica.',
    'Detenga la reproducción en R03 de CMP-01: el indicador cae de 100 % a 66,67 % y termina en 90 %.',
    'Cierre con «Referencia caída»: la regla no se ejecuta y el resultado es ERROR, no FAIL; el indicador no es calculable.',
  ],
};
