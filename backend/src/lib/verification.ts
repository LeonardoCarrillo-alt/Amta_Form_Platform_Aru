/**
 * Reglas del proceso de verificación de colaboradores (F10, design.md §5.3-5.4).
 *
 * Lógica pura, sin acceso a datos: la Lambda `reviews` calcula los contadores y
 * llama a `evaluarVerificacion`; la Lambda `responses` usa
 * `decidirEstadoRevisionInicial` para el muestreo de verificados.
 */

import type { EstadoRevision, EstadoVerificacion } from './types';

/** Cantidad de primeras respuestas que se revisan manualmente. */
export const MUESTREO_INICIAL = 20;

/** Mínimo de aprobadas de las primeras 20 para verificar (90 %). */
export const UMBRAL_VERIFICACION = 18;

/** Para verificados, 1 de cada N entra a la cola manual. */
export const TAMANO_MUESTREO_VERIFICADO = 10;

export interface EstadoVerificacionEntrada {
  primeras_revisiones_completadas: number;
  primeras_aprobadas: number;
  estado_verificacion?: EstadoVerificacion;
}

export interface ResultadoVerificacion {
  estado_verificacion: EstadoVerificacion;
  /** true si el estado cambió respecto al valor de entrada. */
  cambio: boolean;
}

/**
 * Evalúa si un colaborador debe pasar a "verificado".
 * Una vez verificado no se degrada automáticamente: solo un administrador
 * puede revertirlo (F10.6).
 */
export function evaluarVerificacion(estado: EstadoVerificacionEntrada): ResultadoVerificacion {
  const actual: EstadoVerificacion = estado.estado_verificacion ?? 'nuevo';

  if (actual === 'verificado') {
    return { estado_verificacion: 'verificado', cambio: false };
  }

  const cumple =
    estado.primeras_revisiones_completadas >= MUESTREO_INICIAL &&
    estado.primeras_aprobadas >= UMBRAL_VERIFICACION;

  const siguiente: EstadoVerificacion = cumple ? 'verificado' : 'nuevo';
  return { estado_verificacion: siguiente, cambio: siguiente !== actual };
}

export interface EntradaMuestreo {
  estado_verificacion: EstadoVerificacion;
  /** Valor del contador ya incrementado para la respuesta que se está guardando. */
  muestreo_contador: number;
}

export interface ResultadoMuestreo {
  entraColaManual: boolean;
  estado_revision_inicial: EstadoRevision;
}

/**
 * Decide el estado de revisión inicial de una respuesta nueva.
 * - Colaborador nuevo: siempre a la cola manual.
 * - Colaborador verificado: 1 de cada 10 (`contador % 10 === 1`) a la cola;
 *   el resto se aprueba automáticamente (DP-8).
 */
export function decidirEstadoRevisionInicial(entrada: EntradaMuestreo): ResultadoMuestreo {
  if (entrada.estado_verificacion !== 'verificado') {
    return { entraColaManual: true, estado_revision_inicial: 'pendiente' };
  }

  const entra = entrada.muestreo_contador % TAMANO_MUESTREO_VERIFICADO === 1;
  return {
    entraColaManual: entra,
    estado_revision_inicial: entra ? 'pendiente' : 'aprobada',
  };
}
