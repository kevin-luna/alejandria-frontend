import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ContractService } from './contract.service';

/** Acceso a los miembros privados que se sustituyen en las pruebas. */
type GetBlock = (args: { blockNumber: bigint }) => Promise<{ timestamp: bigint }>;
type GetPublication = (id: bigint) => Promise<{ registrationDate: bigint }>;

interface ContractServiceInternals {
  publicClient: { getBlock: GetBlock };
  getPublication: GetPublication;
  getRegistrationDate: (blockNumber: bigint, publicationId: bigint | null) => Promise<Date>;
}

describe('ContractService › fecha de registro', () => {
  const SYSTEM_NOW = new Date('2026-12-22T18:30:00Z');
  const BLOCK_TS = 1_765_000_000n; // segundos
  let internals: ContractServiceInternals;
  let getBlock: Mock<GetBlock>;
  let getPublication: Mock<GetPublication>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(SYSTEM_NOW);

    const service = TestBed.inject(ContractService);
    internals = service as unknown as ContractServiceInternals;

    getBlock = vi.fn<GetBlock>();
    getPublication = vi.fn<GetPublication>();
    internals.publicClient = { getBlock };
    internals.getPublication = getPublication;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('usa el timestamp del bloque que minó la transacción', async () => {
    getBlock.mockResolvedValue({ timestamp: BLOCK_TS });

    const date = await internals.getRegistrationDate(42n, 1n);

    expect(date.getTime()).toBe(Number(BLOCK_TS) * 1000);
    expect(getBlock).toHaveBeenCalledWith({ blockNumber: 42n });
    expect(getPublication).not.toHaveBeenCalled();
  });

  it('si falla la lectura del bloque, usa la fecha almacenada en la publicación', async () => {
    getBlock.mockRejectedValue(new Error('RPC caído'));
    getPublication.mockResolvedValue({ registrationDate: BLOCK_TS });

    const date = await internals.getRegistrationDate(42n, 7n);

    expect(date.getTime()).toBe(Number(BLOCK_TS) * 1000);
    expect(getPublication).toHaveBeenCalledWith(7n);
  });

  it('si no se puede leer de la blockchain, devuelve la hora del sistema', async () => {
    getBlock.mockRejectedValue(new Error('RPC caído'));
    getPublication.mockRejectedValue(new Error('RPC caído'));

    const date = await internals.getRegistrationDate(42n, 7n);

    expect(date.getTime()).toBe(SYSTEM_NOW.getTime());
  });

  it('sin ID de publicación y sin bloque, devuelve la hora del sistema', async () => {
    getBlock.mockRejectedValue(new Error('RPC caído'));

    const date = await internals.getRegistrationDate(42n, null);

    expect(date.getTime()).toBe(SYSTEM_NOW.getTime());
    expect(getPublication).not.toHaveBeenCalled();
  });
});
