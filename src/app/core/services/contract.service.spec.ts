import type { Mock } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  InternalRpcError,
  ResourceUnavailableRpcError,
  SwitchChainError,
  UserRejectedRequestError,
  encodeAbiParameters,
  encodeEventTopics,
} from 'viem';
import { ALEJANDRIA_ABI } from '../models/contract-abi';
import { ContractService, type RegisterParams } from './contract.service';
import { EnvService } from './env.service';
import { MetaMaskService } from './metamask.service';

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

const CONTRACT_ADDRESS = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const CONTENT_HASH = `0x${'ab'.repeat(32)}` as const;
const TX_HASH = `0x${'cd'.repeat(32)}` as const;

/** Red fija, para que las pruebas no dependan del environment con el que se compila. */
const TEST_ENV = {
  contractAddress: CONTRACT_ADDRESS,
  rpcUrl: 'http://127.0.0.1:8545',
  chainId: 31337,
  networkName: 'Localhost',
};

describe('ContractService › lecturas', () => {
  let service: ContractService;
  let readContract: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    readContract = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: EnvService, useValue: TEST_ENV },
        { provide: MetaMaskService, useValue: { account: signal(null) } },
      ],
    });
    service = TestBed.inject(ContractService);
    (service as unknown as { publicClient: unknown }).publicClient = { readContract };
  });

  it.each([
    ['getPublication', (s: ContractService) => s.getPublication(1n), [1n]],
    ['getByHash', (s: ContractService) => s.getByHash(CONTENT_HASH), [CONTENT_HASH]],
    ['getByDoi', (s: ContractService) => s.getByDoi('10.1000/xyz'), ['10.1000/xyz']],
  ] as const)('%s consulta el contrato con su argumento y devuelve la publicación', async (functionName, read, args) => {
    const publication = { id: 1n, title: 'TESIS' };
    readContract.mockResolvedValue(publication);

    const result = await read(service);

    expect(result).toBe(publication);
    expect(readContract).toHaveBeenCalledExactlyOnceWith({
      address: CONTRACT_ADDRESS,
      abi: ALEJANDRIA_ABI,
      functionName,
      args,
    });
  });

  it('getTotalPublications consulta totalPublications y devuelve el total', async () => {
    readContract.mockResolvedValue(12n);

    const total = await service.getTotalPublications();

    expect(total).toBe(12n);
    expect(readContract).toHaveBeenCalledExactlyOnceWith({
      address: CONTRACT_ADDRESS,
      abi: ALEJANDRIA_ABI,
      functionName: 'totalPublications',
    });
  });

  it('propaga sin envolver el error del contrato', async () => {
    const error = new Error('PublicationNotFound(99)');
    readContract.mockRejectedValue(error);

    await expect(service.getPublication(99n)).rejects.toBe(error);
  });
});

describe('ContractService › register', () => {
  const PARAMS: RegisterParams = {
    title: 'TESIS DE GRADO',
    authorNames: ['ADA LOVELACE', 'ALAN TURING'],
    authorAddresses: [ACCOUNT, '0x0000000000000000000000000000000000000000'],
    pubType: 2,
    contentHash: CONTENT_HASH,
    institution: 'UNAM',
    doi: '10.1000/xyz',
    ipfsHash: 'bafyCid',
  };
  const BLOCK_NUMBER = 42n;
  const BLOCK_TS = 1_765_000_000n; // segundos

  /** Log real del evento, codificado como lo devuelve el nodo. */
  const registeredLog = {
    address: CONTRACT_ADDRESS,
    topics: encodeEventTopics({
      abi: ALEJANDRIA_ABI,
      eventName: 'PublicationRegistered',
      args: { id: 7n, registrant: ACCOUNT, contentHash: CONTENT_HASH },
    }),
    data: encodeAbiParameters([{ type: 'uint8' }], [2]),
  };

  let service: ContractService;
  let account: ReturnType<typeof signal<`0x${string}` | null>>;
  let getWalletClient: ReturnType<typeof vi.fn>;
  let publicClient: Record<
    'simulateContract' | 'waitForTransactionReceipt' | 'getBlock',
    ReturnType<typeof vi.fn>
  >;
  let wallet: Record<'switchChain' | 'addChain' | 'writeContract', ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    account = signal<`0x${string}` | null>(ACCOUNT);
    TestBed.configureTestingModule({
      providers: [
        { provide: EnvService, useValue: TEST_ENV },
        { provide: MetaMaskService, useValue: { account } },
      ],
    });
    service = TestBed.inject(ContractService);

    publicClient = {
      simulateContract: vi.fn().mockResolvedValue({}),
      waitForTransactionReceipt: vi.fn().mockResolvedValue({ blockNumber: BLOCK_NUMBER, logs: [registeredLog] }),
      getBlock: vi.fn().mockResolvedValue({ timestamp: BLOCK_TS }),
    };
    wallet = {
      switchChain: vi.fn().mockResolvedValue(undefined),
      addChain: vi.fn().mockResolvedValue(undefined),
      writeContract: vi.fn().mockResolvedValue(TX_HASH),
    };
    getWalletClient = vi.fn().mockReturnValue(wallet);
    Object.assign(service, { publicClient, getWalletClient });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sin cuenta conectada lanza un error y no usa la wallet', async () => {
    account.set(null);

    await expect(service.register(PARAMS)).rejects.toThrow('Conecta tu wallet antes de registrar.');

    expect(getWalletClient).not.toHaveBeenCalled();
    expect(publicClient.simulateContract).not.toHaveBeenCalled();
  });

  it('sin window.ethereum informa que falta MetaMask', async () => {
    // Quita el doble para ejecutar el getWalletClient real.
    delete (service as unknown as { getWalletClient?: unknown }).getWalletClient;
    vi.stubGlobal('ethereum', undefined);

    await expect(service.register(PARAMS)).rejects.toThrow(
      'MetaMask no detectado. Instala la extensión del navegador.',
    );
    expect(publicClient.simulateContract).not.toHaveBeenCalled();
  });

  it('cambia de red, simula, escribe y espera el recibo, en ese orden', async () => {
    await service.register(PARAMS);

    const calls = [
      wallet.switchChain,
      publicClient.simulateContract,
      wallet.writeContract,
      publicClient.waitForTransactionReceipt,
    ];
    calls.forEach((call) => expect(call).toHaveBeenCalledTimes(1));
    const order = calls.map((call) => call.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(wallet.switchChain).toHaveBeenCalledWith({ id: 31337 });
    expect(wallet.addChain).not.toHaveBeenCalled();
    expect(publicClient.waitForTransactionReceipt).toHaveBeenCalledWith({ hash: TX_HASH });
  });

  it('devuelve el hash, el ID del evento y la fecha del bloque', async () => {
    const result = await service.register(PARAMS);

    expect(result).toEqual({
      txHash: TX_HASH,
      publicationId: 7n,
      registrationDate: new Date(Number(BLOCK_TS) * 1000),
    });
    expect(publicClient.getBlock).toHaveBeenCalledWith({ blockNumber: BLOCK_NUMBER });
  });

  it('avisa de cada paso justo antes de la operación que describe', async () => {
    const events: string[] = [];
    const record = (name: string, mock: ReturnType<typeof vi.fn>, result: unknown) =>
      mock.mockImplementation(async () => {
        events.push(name);
        return result;
      });
    record('switchChain', wallet.switchChain, undefined);
    record('simulateContract', publicClient.simulateContract, {});
    record('writeContract', wallet.writeContract, TX_HASH);
    record('waitForTransactionReceipt', publicClient.waitForTransactionReceipt, {
      blockNumber: BLOCK_NUMBER,
      logs: [registeredLog],
    });

    await service.register(PARAMS, (step) => events.push(`paso: ${step}`));

    expect(events).toEqual([
      'paso: awaiting-wallet',
      'switchChain',
      'paso: simulating',
      'simulateContract',
      'paso: awaiting-wallet',
      'writeContract',
      'paso: mining',
      'waitForTransactionReceipt',
    ]);
  });

  it('simula y escribe con los mismos argumentos', async () => {
    await service.register(PARAMS);

    const expected = {
      address: CONTRACT_ADDRESS,
      abi: ALEJANDRIA_ABI,
      functionName: 'register',
      account: ACCOUNT,
      args: [PARAMS],
    };
    expect(publicClient.simulateContract).toHaveBeenCalledWith(expected);
    expect(wallet.writeContract).toHaveBeenCalledWith(expected);
  });

  it('si el recibo no trae el evento, el ID es null', async () => {
    publicClient.waitForTransactionReceipt.mockResolvedValue({ blockNumber: BLOCK_NUMBER, logs: [] });

    const result = await service.register(PARAMS);

    expect(result.publicationId).toBeNull();
    expect(result.txHash).toBe(TX_HASH);
  });

  it('si no se pueden interpretar los logs, el ID es null y no lanza error', async () => {
    // Sin una lista de logs, parseEventLogs lanza un TypeError.
    publicClient.waitForTransactionReceipt.mockResolvedValue({ blockNumber: BLOCK_NUMBER, logs: null });

    const result = await service.register(PARAMS);

    expect(result.publicationId).toBeNull();
    expect(result.txHash).toBe(TX_HASH);
  });

  it('si MetaMask no conoce la red (4902), la agrega y continúa', async () => {
    wallet.switchChain.mockRejectedValue(new SwitchChainError(new Error('Unrecognized chain ID')));

    await service.register(PARAMS);

    expect(wallet.addChain).toHaveBeenCalledTimes(1);
    expect(wallet.addChain.mock.calls[0][0].chain).toMatchObject({
      id: 31337,
      name: 'Localhost',
      rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
    });
    expect(wallet.writeContract).toHaveBeenCalledTimes(1);
  });

  it('reconoce el 4902 que MetaMask móvil envuelve en un error interno', async () => {
    const raw = Object.assign(new Error('Internal JSON-RPC error.'), {
      code: -32603,
      data: { originalError: { code: 4902, message: 'Unrecognized chain ID' } },
    });
    wallet.switchChain.mockRejectedValue(new InternalRpcError(raw));

    await service.register(PARAMS);

    expect(wallet.addChain).toHaveBeenCalledTimes(1);
    expect(wallet.writeContract).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['el usuario rechaza el cambio de red', new UserRejectedRequestError(new Error('rechazado'))],
    ['ya hay una solicitud abierta en MetaMask', new ResourceUnavailableRpcError(new Error('pendiente'))],
    ['hay un error interno sin 4902', new InternalRpcError(new Error('interno'))],
  ])('si %s, propaga el error sin agregar la red ni continuar', async (_case, error) => {
    wallet.switchChain.mockRejectedValue(error);

    await expect(service.register(PARAMS)).rejects.toBe(error);

    expect(wallet.addChain).not.toHaveBeenCalled();
    expect(publicClient.simulateContract).not.toHaveBeenCalled();
    expect(wallet.writeContract).not.toHaveBeenCalled();
  });

  it('si el usuario rechaza agregar la red, propaga el error y no continúa', async () => {
    const error = new UserRejectedRequestError(new Error('rechazado'));
    wallet.switchChain.mockRejectedValue(new SwitchChainError(new Error('Unrecognized chain ID')));
    wallet.addChain.mockRejectedValue(error);

    await expect(service.register(PARAMS)).rejects.toBe(error);

    expect(publicClient.simulateContract).not.toHaveBeenCalled();
    expect(wallet.writeContract).not.toHaveBeenCalled();
  });

  it('si la simulación revierte, propaga el error y no envía la transacción', async () => {
    const error = new Error('ContentHashAlreadyRegistered');
    publicClient.simulateContract.mockRejectedValue(error);
    const onStep = vi.fn();

    await expect(service.register(PARAMS, onStep)).rejects.toBe(error);

    expect(wallet.writeContract).not.toHaveBeenCalled();
    expect(onStep.mock.calls).toEqual([['awaiting-wallet'], ['simulating']]);
  });

  it('si el usuario rechaza la firma, propaga el error y no espera el recibo', async () => {
    const error = new Error('User rejected the request.');
    wallet.writeContract.mockRejectedValue(error);
    const onStep = vi.fn();

    await expect(service.register(PARAMS, onStep)).rejects.toBe(error);

    expect(onStep).not.toHaveBeenCalledWith('mining');
    expect(publicClient.waitForTransactionReceipt).not.toHaveBeenCalled();
  });
});
