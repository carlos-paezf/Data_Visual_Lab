/** Escenarios de los capítulos 2 a 5 (tipos de datos y almacenamiento, Warehouse, Lake y Lakehouse). */
import type { DBuilders } from './scenarios-d';
import { buildD4 } from './scenarios-d-a-lake';
import { buildD5 } from './scenarios-d-a-lakehouse';
import { buildD2 } from './scenarios-d-a-storage';
import { buildD3 } from './scenarios-d-a-warehouse';

export const D_BUILDERS_A: DBuilders = {
  'D2-storage': buildD2,
  'D3-warehouse': buildD3,
  'D4-lake': buildD4,
  'D5-lakehouse': buildD5,
};
