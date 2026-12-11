/** Consultas (especificación §5.1): álgebra relacional, poblaciones y diferenciación. No importa `policy/` ni `enforce/`. */
export { aggregateRel, colKey, compareScalars, filterRel, hashKey, joinRel, matchesPredicate, sortRel } from './relation';
export type { AggGroup, AggResult, Cells, MeasureSpec, Rel, RelRow } from './relation';
export { lineageOf, uniqueSorted, unionHolders } from './population';
export type { LineageRows } from './population';
export { answeredPopulation, isBlockedByDifferencing } from './differencing';
export type { DifferencingInput } from './differencing';
