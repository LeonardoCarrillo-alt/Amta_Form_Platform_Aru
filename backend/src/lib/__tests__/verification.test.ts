import { describe, expect, it } from '@jest/globals';
import {
  MUESTREO_INICIAL,
  UMBRAL_VERIFICACION,
  decidirEstadoRevisionInicial,
  evaluarVerificacion,
} from '../verification';

describe('evaluarVerificacion', () => {
  it('no verifica antes de completar las 20 revisiones', () => {
    const result = evaluarVerificacion({
      primeras_revisiones_completadas: MUESTREO_INICIAL - 1,
      primeras_aprobadas: UMBRAL_VERIFICACION,
      estado_verificacion: 'nuevo',
    });
    expect(result).toEqual({ estado_verificacion: 'nuevo', cambio: false });
  });

  it('verifica con 20 revisadas y 18 aprobadas', () => {
    const result = evaluarVerificacion({
      primeras_revisiones_completadas: 20,
      primeras_aprobadas: 18,
      estado_verificacion: 'nuevo',
    });
    expect(result).toEqual({ estado_verificacion: 'verificado', cambio: true });
  });

  it('no verifica con 20 revisadas y 17 aprobadas', () => {
    const result = evaluarVerificacion({
      primeras_revisiones_completadas: 20,
      primeras_aprobadas: 17,
      estado_verificacion: 'nuevo',
    });
    expect(result).toEqual({ estado_verificacion: 'nuevo', cambio: false });
  });

  it('no degrada a un colaborador ya verificado', () => {
    const result = evaluarVerificacion({
      primeras_revisiones_completadas: 20,
      primeras_aprobadas: 0,
      estado_verificacion: 'verificado',
    });
    expect(result).toEqual({ estado_verificacion: 'verificado', cambio: false });
  });

  it('asume "nuevo" si falta el estado', () => {
    const result = evaluarVerificacion({
      primeras_revisiones_completadas: 20,
      primeras_aprobadas: 18,
    });
    expect(result.estado_verificacion).toBe('verificado');
  });
});

describe('decidirEstadoRevisionInicial', () => {
  it('manda a la cola manual a los colaboradores nuevos', () => {
    expect(
      decidirEstadoRevisionInicial({ estado_verificacion: 'nuevo', muestreo_contador: 3 }),
    ).toEqual({ entraColaManual: true, estado_revision_inicial: 'pendiente' });
  });

  it('para verificados, 1 de cada 10 entra a la cola manual', () => {
    const entradas = Array.from({ length: 10 }, (_, index) => index + 1);
    const manuales = entradas.filter(
      (contador) =>
        decidirEstadoRevisionInicial({
          estado_verificacion: 'verificado',
          muestreo_contador: contador,
        }).entraColaManual,
    );
    expect(manuales).toEqual([1]);
  });

  it('aprueba automáticamente las 9 restantes de cada 10', () => {
    expect(
      decidirEstadoRevisionInicial({ estado_verificacion: 'verificado', muestreo_contador: 5 }),
    ).toEqual({ entraColaManual: false, estado_revision_inicial: 'aprobada' });
  });
});
