import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { fakeClient } from '../../__tests__/fakes';
import type { LexicoItem } from '../../../lib/types';
import { crearLexico, importarLexico, listarLexico } from '../service';

beforeAll(() => {
  process.env.TABLE_LEXICO = 'Lexico';
});

const item: LexicoItem = {
  palabra_id: '11111111-1111-4111-8111-111111111111',
  texto_es: 'agua',
  tipo: 'palabra',
  categoria: 'naturaleza',
  estado: 'pendiente',
  aprobadas_texto: 0,
  aprobadas_audio: 0,
  reservas_activas: 0,
  creado_en: '2026-12-01T10:00:00.000Z',
};

describe('lexicon', () => {
  it('lista por estado usando el GSI', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [item] }) });
    const resultado = await listarLexico({ estado: 'pendiente', limit: 10 }, { client });
    expect(resultado.items).toEqual([item]);
  });

  it('crea un elemento pendiente', async () => {
    const { client, send } = fakeClient({ put: () => ({}) });
    const resultado = await crearLexico(
      { texto_es: 'luna', tipo: 'palabra', categoria: 'naturaleza' },
      { client, newId: () => item.palabra_id, now: () => new Date('2026-12-01T10:00:00.000Z') },
    );
    expect(resultado).toEqual({ palabra_id: item.palabra_id });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('importa CSV e informa filas inválidas sin bloquear las válidas', async () => {
    const csv = [
      'texto_es,tipo,categoria',
      'agua,palabra,naturaleza',
      'fuego,palabra,naturaleza',
      'luna,palabra,naturaleza',
      'sol,otro,naturaleza',
      ',palabra,naturaleza',
    ].join('\n');
    const ids = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ];
    let indice = 0;
    const newId = () => ids[indice++];
    const { client } = fakeClient({ batchWrite: () => ({}) });

    const resultado = await importarLexico(Buffer.from(csv), 'frases.csv', { client, newId });

    expect(resultado.importadas).toBe(3);
    expect(resultado.rechazadas).toBe(2);
    expect(resultado.errores.map((e) => e.campo)).toEqual(['tipo', 'texto_es']);
  });
});
