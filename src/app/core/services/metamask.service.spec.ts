import { TestBed } from '@angular/core/testing';
import { createEVMClient } from '@metamask/connect-evm';
import { EnvService } from './env.service';
import { MetaMaskService } from './metamask.service';

vi.mock('@metamask/connect-evm', () => ({ createEVMClient: vi.fn() }));

const ACCOUNT = '0x1234567890abcdef1234567890abcdef12345678';
const OTHER_ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const CHAIN_ID = '0x7a69';
const RPC_URL = 'http://127.0.0.1:8545';

/** Parte de las opciones de createEVMClient que se comprueba en las pruebas. */
interface ClientOptions {
  api: { supportedNetworks: Record<string, string> };
  eventHandlers: {
    accountsChanged: (accounts: string[]) => void;
    chainChanged: (chainId: string) => void;
    disconnect: () => void;
  };
}

describe('MetaMaskService', () => {
  const createClient = vi.mocked(createEVMClient);
  let service: MetaMaskService;
  let client: {
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    client = {
      connect: vi.fn().mockResolvedValue({ accounts: [ACCOUNT], chainId: CHAIN_ID }),
      disconnect: vi.fn().mockResolvedValue(undefined),
    };
    createClient.mockReset();
    createClient.mockResolvedValue(client as never);
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    TestBed.configureTestingModule({
      providers: [{ provide: EnvService, useValue: { chainIdHex: CHAIN_ID, rpcUrl: RPC_URL } }],
    });
    service = TestBed.inject(MetaMaskService);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  function clientOptions(): ClientOptions {
    return createClient.mock.calls[0][0] as unknown as ClientOptions;
  }

  function expectDisconnected(): void {
    expect(service.status()).toBe('disconnected');
    expect(service.isConnected()).toBe(false);
    expect(service.account()).toBeNull();
  }

  it('empieza desconectado, sin cuenta ni red, y sin iniciar el SDK', () => {
    expectDisconnected();
    expect(service.chainId()).toBeNull();
    expect(createClient).not.toHaveBeenCalled();
  });

  describe('connect', () => {
    it('pasa por "connecting" y termina conectado con la cuenta y la red', async () => {
      const connecting = service.connect();
      expect(service.status()).toBe('connecting');
      expect(service.isConnected()).toBe(false);

      await expect(connecting).resolves.toBe(ACCOUNT);

      expect(service.status()).toBe('connected');
      expect(service.isConnected()).toBe(true);
      expect(service.account()).toBe(ACCOUNT);
      expect(service.chainId()).toBe(CHAIN_ID);
    });

    it('pide la red del environment', async () => {
      await service.connect();

      expect(client.connect).toHaveBeenCalledExactlyOnceWith({ chainIds: [CHAIN_ID], forceRequest: true });
    });

    it('sin cuentas autorizadas queda desconectado y devuelve null', async () => {
      client.connect.mockResolvedValue({ accounts: [], chainId: CHAIN_ID });

      await expect(service.connect()).resolves.toBeNull();

      expectDisconnected();
    });

    it('si el usuario rechaza la conexión queda desconectado y devuelve null, sin lanzar error', async () => {
      client.connect.mockRejectedValue(new Error('User rejected the request.'));

      await expect(service.connect()).resolves.toBeNull();

      expectDisconnected();
    });

    it('tras un rechazo se puede volver a intentar', async () => {
      client.connect.mockRejectedValueOnce(new Error('User rejected the request.'));
      await service.connect();

      await expect(service.connect()).resolves.toBe(ACCOUNT);

      expect(service.isConnected()).toBe(true);
    });

    it('crea el cliente del SDK una sola vez, también con llamadas simultáneas', async () => {
      await Promise.all([service.connect(), service.connect()]);
      await service.connect();

      expect(createClient).toHaveBeenCalledTimes(1);
      expect(client.connect).toHaveBeenCalledTimes(3);
    });

    it('si falla la creación del cliente, el siguiente intento lo crea de nuevo y conecta', async () => {
      createClient.mockRejectedValueOnce(new Error('indexedDB is not available in this environment'));
      await expect(service.connect()).resolves.toBeNull();
      expectDisconnected();

      await expect(service.connect()).resolves.toBe(ACCOUNT);

      expect(createClient).toHaveBeenCalledTimes(2);
      expect(service.isConnected()).toBe(true);
    });

    it('dos llamadas simultáneas que fallan comparten un solo intento de crear el cliente', async () => {
      createClient.mockRejectedValueOnce(new Error('indexedDB is not available in this environment'));

      await expect(Promise.all([service.connect(), service.connect()])).resolves.toEqual([null, null]);

      expect(createClient).toHaveBeenCalledTimes(1);
      expectDisconnected();
    });
  });

  describe('disconnect', () => {
    it.each(['termina bien', 'falla'])('limpia la cuenta y la red si el SDK %s', async (outcome) => {
      await service.connect();
      if (outcome === 'falla') client.disconnect.mockRejectedValue(new Error('SDK caído'));

      await service.disconnect();

      expect(client.disconnect).toHaveBeenCalledTimes(1);
      expectDisconnected();
      expect(service.chainId()).toBeNull();
    });
  });

  describe('eventos de la wallet', () => {
    beforeEach(async () => {
      await service.connect();
    });

    it('accountsChanged sin cuentas desconecta', () => {
      clientOptions().eventHandlers.accountsChanged([]);

      expectDisconnected();
    });

    it('accountsChanged con otra cuenta la actualiza y sigue conectado', () => {
      clientOptions().eventHandlers.accountsChanged([OTHER_ACCOUNT, ACCOUNT]);

      expect(service.account()).toBe(OTHER_ACCOUNT);
      expect(service.isConnected()).toBe(true);
    });

    it('chainChanged actualiza la red y conserva la cuenta', () => {
      clientOptions().eventHandlers.chainChanged('0xaa36a7');

      expect(service.chainId()).toBe('0xaa36a7');
      expect(service.account()).toBe(ACCOUNT);
    });

    it('disconnect limpia la cuenta y la red', () => {
      clientOptions().eventHandlers.disconnect();

      expectDisconnected();
      expect(service.chainId()).toBeNull();
    });
  });

  describe('redes admitidas', () => {
    it('asocia la red del environment con su URL de RPC', async () => {
      await service.connect();

      expect(clientOptions().api.supportedNetworks).toEqual({ [CHAIN_ID]: RPC_URL });
    });

    it('con el environment real, la URL de RPC incluye http:// o https://', async () => {
      TestBed.resetTestingModule();

      await TestBed.inject(MetaMaskService).connect();

      const urls = Object.values(clientOptions().api.supportedNetworks);
      expect(urls).toHaveLength(1);
      expect(urls[0]).toMatch(/^https?:\/\/\S+$/);
    });
  });

  it('formatAddress abrevia la dirección', () => {
    expect(service.formatAddress(ACCOUNT)).toBe('0x1234…5678');
  });
});
