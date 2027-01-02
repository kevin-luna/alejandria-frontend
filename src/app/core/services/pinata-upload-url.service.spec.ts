import { TestBed } from '@angular/core/testing';
import { initializeApp } from 'firebase/app';
import { ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { EnvService } from './env.service';
import { PinataUploadUrlService } from './pinata-upload-url.service';

vi.mock('firebase/app', () => ({ initializeApp: vi.fn() }));
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(),
  ReCaptchaEnterpriseProvider: vi.fn(
    class {
      constructor(readonly siteKey: string) {}
    },
  ),
}));
vi.mock('firebase/functions', () => ({ getFunctions: vi.fn(), httpsCallable: vi.fn() }));

const APP = { name: 'app-de-prueba' };
const FUNCTIONS = { region: 'europe-west1' };
const FIREBASE_CONFIG = { projectId: 'proyecto-de-prueba' };
const UPLOAD_URL = { url: 'https://uploads.pinata.cloud/v3/files/firmada', mimeType: 'application/pdf' };
const APP_CHECK_MESSAGE = 'La app no pudo verificarse con App Check. Recarga la página e intenta de nuevo.';
const LOAD_MESSAGE =
  'No hay conexión con el servicio de subida. Revisa tu internet e inténtalo de nuevo; si sigue fallando, recarga la página.';

/** Error de una función invocable, con el código que agrega el SDK de Firebase. */
function callableError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

function debugToken(): unknown {
  return (globalThis as Record<string, unknown>)['FIREBASE_APPCHECK_DEBUG_TOKEN'];
}

describe('PinataUploadUrlService', () => {
  const file = new File(['abc'], 'tesis.pdf', { type: 'application/pdf' });
  let callable: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    callable = vi.fn().mockResolvedValue({ data: UPLOAD_URL });
    vi.mocked(initializeApp).mockReturnValue(APP as never);
    vi.mocked(initializeAppCheck).mockReturnValue({} as never);
    vi.mocked(getFunctions).mockReturnValue(FUNCTIONS as never);
    vi.mocked(httpsCallable).mockReturnValue(callable as never);
    delete (globalThis as Record<string, unknown>)['FIREBASE_APPCHECK_DEBUG_TOKEN'];
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>)['FIREBASE_APPCHECK_DEBUG_TOKEN'];
  });

  function setup(appCheckDebugToken: boolean | string = false): PinataUploadUrlService {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: EnvService,
          useValue: {
            firebase: FIREBASE_CONFIG,
            recaptchaEnterpriseSiteKey: 'clave-de-sitio',
            functionsRegion: 'europe-west1',
            appCheckDebugToken,
          },
        },
      ],
    });
    return TestBed.inject(PinataUploadUrlService);
  }

  describe('create', () => {
    it('envía el nombre y el tamaño del archivo y devuelve la URL firmada y el MIME', async () => {
      const result = await setup().create(file);

      expect(result).toEqual(UPLOAD_URL);
      expect(callable).toHaveBeenCalledExactlyOnceWith({ fileName: 'tesis.pdf', fileSize: 3 });
    });

    it('llama a createPinataUploadUrl con tokens de App Check de un solo uso', async () => {
      await setup().create(file);

      expect(httpsCallable).toHaveBeenCalledExactlyOnceWith(FUNCTIONS, 'createPinataUploadUrl', {
        limitedUseAppCheckTokens: true,
      });
    });

    it('pide una URL nueva para cada archivo', async () => {
      const service = setup();
      const second = { url: 'https://uploads.pinata.cloud/v3/files/otra', mimeType: 'text/plain' };
      callable.mockResolvedValueOnce({ data: UPLOAD_URL }).mockResolvedValueOnce({ data: second });

      await service.create(file);

      await expect(service.create(new File(['hola'], 'notas.txt'))).resolves.toEqual(second);
      expect(callable).toHaveBeenLastCalledWith({ fileName: 'notas.txt', fileSize: 4 });
    });
  });

  describe('inicialización de Firebase', () => {
    it('no inicializa Firebase hasta que se pide una URL', () => {
      setup();

      expect(initializeApp).not.toHaveBeenCalled();
      expect(initializeAppCheck).not.toHaveBeenCalled();
    });

    it('usa la configuración, la clave de reCAPTCHA y la región del environment', async () => {
      await setup().create(file);

      expect(initializeApp).toHaveBeenCalledExactlyOnceWith(FIREBASE_CONFIG);
      expect(ReCaptchaEnterpriseProvider).toHaveBeenCalledExactlyOnceWith('clave-de-sitio');
      expect(initializeAppCheck).toHaveBeenCalledExactlyOnceWith(APP, {
        provider: vi.mocked(ReCaptchaEnterpriseProvider).mock.instances[0],
        isTokenAutoRefreshEnabled: true,
      });
      expect(getFunctions).toHaveBeenCalledExactlyOnceWith(APP, 'europe-west1');
    });

    it('inicializa Firebase y App Check una sola vez aunque se pidan varias URL', async () => {
      const service = setup();

      await service.create(file);
      await service.create(file);

      expect(initializeApp).toHaveBeenCalledTimes(1);
      expect(initializeAppCheck).toHaveBeenCalledTimes(1);
      expect(callable).toHaveBeenCalledTimes(2);
    });

    it('dos peticiones simultáneas comparten la misma inicialización', async () => {
      // Se prueba getFunctions y no create: vi.mock no admite dos import() simultáneos del
      // mismo módulo (el segundo recibe el módulo real).
      const internals = setup() as unknown as { getFunctions: () => Promise<unknown> };

      const results = await Promise.all([internals.getFunctions(), internals.getFunctions()]);

      expect(results).toEqual([FUNCTIONS, FUNCTIONS]);
      expect(initializeApp).toHaveBeenCalledTimes(1);
      expect(initializeAppCheck).toHaveBeenCalledTimes(1);
    });

    it.each([true, 'token-registrado'])(
      'con el token de depuración %s lo define antes de iniciar App Check',
      async (token) => {
        let tokenAtInit: unknown;
        vi.mocked(initializeAppCheck).mockImplementation(() => {
          tokenAtInit = debugToken();
          return {} as never;
        });

        await setup(token).create(file);

        expect(tokenAtInit).toBe(token);
      },
    );

    it('sin token de depuración (producción) no lo define', async () => {
      await setup(false).create(file);

      expect(initializeAppCheck).toHaveBeenCalledTimes(1);
      expect('FIREBASE_APPCHECK_DEBUG_TOKEN' in globalThis).toBe(false);
    });
  });

  describe('fallo al preparar Firebase', () => {
    /** Lo que lanza el navegador cuando no puede descargar un import() dinámico. */
    const importError = new TypeError('Failed to fetch dynamically imported module: https://x/chunk-ABC.js');
    let consoleError: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      consoleError.mockRestore();
    });

    /** Hace que falle la descarga de Firebase solo la primera vez. */
    function failFirstLoad(service: PinataUploadUrlService) {
      const internals = service as unknown as { initFirebase: () => Promise<unknown> };
      return vi.spyOn(internals, 'initFirebase').mockRejectedValueOnce(importError);
    }

    it('muestra un mensaje claro y deja el error original en la consola', async () => {
      const service = setup();
      failFirstLoad(service);

      await expect(service.create(file)).rejects.toThrow(new Error(LOAD_MESSAGE));

      expect(consoleError).toHaveBeenCalledExactlyOnceWith(expect.any(String), importError);
      expect(callable).not.toHaveBeenCalled();
    });

    it('el siguiente intento prepara Firebase de nuevo y obtiene la URL', async () => {
      const service = setup();
      const initFirebase = failFirstLoad(service);
      await expect(service.create(file)).rejects.toThrow();

      await expect(service.create(file)).resolves.toEqual(UPLOAD_URL);

      expect(initFirebase).toHaveBeenCalledTimes(2);
    });

    it('también se recupera si falla App Check con la app ya creada', async () => {
      const service = setup();
      vi.mocked(initializeAppCheck).mockImplementationOnce(() => {
        throw new Error('App Check no disponible');
      });
      await expect(service.create(file)).rejects.toThrow(new Error(LOAD_MESSAGE));

      await expect(service.create(file)).resolves.toEqual(UPLOAD_URL);
    });

    it('dos peticiones simultáneas que fallan comparten un solo intento', async () => {
      const service = setup();
      const initFirebase = failFirstLoad(service);

      const results = await Promise.allSettled([service.create(file), service.create(file)]);

      expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
      expect(initFirebase).toHaveBeenCalledTimes(1);
    });
  });

  describe('errores de la función', () => {
    it.each(['functions/unauthenticated', 'functions/permission-denied'])(
      '%s se explica como un fallo de App Check',
      async (code) => {
        callable.mockRejectedValue(callableError(code, 'Unauthenticated'));

        await expect(setup().create(file)).rejects.toThrow(new Error(APP_CHECK_MESSAGE));
      },
    );

    it('cualquier otro error conserva su mensaje', async () => {
      callable.mockRejectedValue(callableError('functions/invalid-argument', 'Tipo de archivo no admitido.'));

      await expect(setup().create(file)).rejects.toThrow(new Error('Tipo de archivo no admitido.'));
    });

    it('tras un error de la función se puede volver a intentar', async () => {
      const service = setup();
      callable.mockRejectedValueOnce(callableError('functions/unavailable', 'Intenta de nuevo.'));
      await expect(service.create(file)).rejects.toThrow('Intenta de nuevo.');

      await expect(service.create(file)).resolves.toEqual(UPLOAD_URL);
    });
  });
});
