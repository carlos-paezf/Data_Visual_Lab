import { hashText } from './safe';
import type { Classification } from './types';

/** Módulo hoja de gobernanza (sin dependencias del motor): orden de clasificaciones y seudonimización simulada. */

/** Orden de las clasificaciones: public < internal < restricted. */
export const classificationRank = (c: Classification): number => (c === 'public' ? 0 : c === 'internal' ? 1 : 2);

/** Sal fija del escenario (ficticia). */
export const PSEUDONYM_SALT = 'medallion-sal-simulada-2026';
export const PSEUDONYMIZATION_NOTE = 'Seudonimización SIMULADA: token determinista (hash no criptográfico + sal fija del escenario). No es anonimización: quien conozca la sal puede reidentificar.';

/** Token determinista del cliente: `CLI-` + hash no criptográfico de la clave y la sal fija. */
export const pseudonymize = (customerId: string): string => `CLI-${hashText(`${PSEUDONYM_SALT}:${customerId}`).slice(0, 8).toUpperCase()}`;
