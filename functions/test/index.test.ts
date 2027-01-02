import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { getApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { logger } from 'firebase-functions';
import { ALLOWED_EXTENSIONS } from '../../src/app/core/models/allowed-file-types.js';
import { createPinataUploadUrl } from '../src/index.js';

const JWT = 'jwt-secreto-de-prueba';
const SIGNED_URL = 'https://uploads.pinata.cloud/firmada?X-Signature=abc';
const MAX_UPLOAD_BYTES = 100_000_000;
const VALID_DATA = { fileName: 'tesis.pdf', fileSize: 1000 };
const NOW = new Date('2026-06-15T12:00:00.000Z');

const realFetch = globalThis.fetch;

type FetchMock = ReturnType<typeof mockFetch>;

/** Simula la respuesta de Pinata; ningún test sale a la red. */
function mockFetch(respond: () => Response = () => Response.json({ data: SIGNED_URL })) {
  return mock.method(globalThis, 'fetch', async (_url: string | URL | Request, _init?: RequestInit) => respond());
}

/** Ejecuta el cuerpo de la función, sin la capa HTTP ni App Check. */
async function run(data: unknown) {
  type CallableRequest = Parameters<typeof createPinataUploadUrl.run>[0];
  return createPinataUploadUrl.run({ data } as CallableRequest);
}

function sentBody(fetchMock: FetchMock): Record<string, unknown> {
  return JSON.parse(fetchMock.mock.calls[0].arguments[1]!.body as string);
}

describe('createPinataUploadUrl', () => {
  let fetchMock: FetchMock;
  let logError: ReturnType<typeof mockLogger>;

  function mockLogger(level: 'error' | 'info') {
    return mock.method(logger, level, (..._args: unknown[]) => undefined);
  }

  beforeEach(() => {
    process.env['PINATA_JWT'] = JWT;
    fetchMock = mockFetch();
    logError = mockLogger('error');
    mockLogger('info');
  });

  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
    delete process.env['PINATA_JWT'];
  });

  async function assertRejectedBeforePinata(data: unknown, message: string): Promise<void> {
    await assert.rejects(run(data), { code: 'invalid-argument', message });
    assert.equal(fetchMock.mock.callCount(), 0);
  }

  describe('createPinataUploadUrl › petición a Pinata', () => {
    it('devuelve la URL firmada y el MIME del archivo', async () => {
      assert.deepEqual(await run(VALID_DATA), { url: SIGNED_URL, mimeType: 'application/pdf' });
    });

    it('pide la firma una sola vez, con el JWT en la cabecera', async () => {
      await run(VALID_DATA);

      assert.equal(fetchMock.mock.callCount(), 1);
      const [url, init] = fetchMock.mock.calls[0].arguments;
      assert.equal(url, 'https://uploads.pinata.cloud/v3/files/sign');
      assert.equal(init!.method, 'POST');
      assert.deepEqual(init!.headers, {
        Authorization: `Bearer ${JWT}`,
        'Content-Type': 'application/json',
      });
    });

    it('limita la URL en tiempo, tamaño y tipo', async () => {
      mock.timers.enable({ apis: ['Date'], now: NOW });

      await run(VALID_DATA);

      assert.deepEqual(sentBody(fetchMock), {
        network: 'public',
        date: NOW.getTime() / 1000,
        expires: 60,
        filename: 'tesis.pdf',
        max_file_size: MAX_UPLOAD_BYTES,
        allow_mime_types: ['application/pdf'],
        keyvalues: { app: 'alejandria' },
      });
    });
  });

  describe('createPinataUploadUrl › tipo de archivo', () => {
    const EXPECTED_MIME: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.doc': 'application/msword',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.txt': 'text/plain',
      '.epub': 'application/epub+zip',
      '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      '.odt': 'application/vnd.oasis.opendocument.text',
      '.odp': 'application/vnd.oasis.opendocument.presentation',
    };

    it('cubre exactamente las extensiones que admite el frontend', () => {
      assert.deepEqual(Object.keys(EXPECTED_MIME).sort(), [...ALLOWED_EXTENSIONS].sort());
    });

    for (const extension of ALLOWED_EXTENSIONS) {
      it(`admite ${extension}, como el frontend, y limita la subida a su MIME`, async () => {
        const { mimeType } = await run({ fileName: `tesis${extension}`, fileSize: 1000 });

        assert.equal(mimeType, EXPECTED_MIME[extension]);
        assert.deepEqual(sentBody(fetchMock)['allow_mime_types'], [EXPECTED_MIME[extension]]);
      });
    }

    it('acepta la extensión en mayúsculas', async () => {
      const { mimeType } = await run({ fileName: 'TESIS.PDF', fileSize: 1000 });

      assert.equal(mimeType, 'application/pdf');
    });

    for (const fileName of ['virus.exe', 'tesis', 'tesis.', 'tesis.pdf.exe']) {
      it(`rechaza "${fileName}"`, async () => {
        await assertRejectedBeforePinata({ fileName, fileSize: 1000 }, 'Tipo de archivo no admitido.');
      });
    }
  });

  describe('createPinataUploadUrl › nombre del archivo', () => {
    for (const [label, data] of [
      ['sin datos (null)', null],
      ['sin datos (undefined)', undefined],
      ['con un objeto vacío', {}],
      ['con el nombre vacío', { fileName: '', fileSize: 1000 }],
      ['con un nombre de solo espacios', { fileName: '   ', fileSize: 1000 }],
      ['con un nombre que no es texto', { fileName: 42, fileSize: 1000 }],
    ] as const) {
      it(`rechaza la petición ${label}`, async () => {
        await assertRejectedBeforePinata(data, 'Nombre de archivo no válido.');
      });
    }

    it('acepta un nombre de 255 caracteres', async () => {
      const fileName = `${'a'.repeat(251)}.pdf`;

      await run({ fileName, fileSize: 1000 });

      assert.equal(sentBody(fetchMock)['filename'], fileName);
    });

    it('rechaza un nombre de 256 caracteres', async () => {
      const fileName = `${'a'.repeat(252)}.pdf`;

      await assertRejectedBeforePinata({ fileName, fileSize: 1000 }, 'Nombre de archivo no válido.');
    });
  });

  describe('createPinataUploadUrl › tamaño del archivo', () => {
    for (const fileSize of [1, MAX_UPLOAD_BYTES]) {
      it(`acepta ${fileSize} bytes`, async () => {
        assert.equal((await run({ fileName: 'tesis.pdf', fileSize })).url, SIGNED_URL);
      });
    }

    for (const fileSize of [0, -1, MAX_UPLOAD_BYTES + 1, 10.5, NaN, '1000', undefined]) {
      it(`rechaza el tamaño ${typeof fileSize === 'string' ? `"${fileSize}"` : fileSize}`, async () => {
        await assertRejectedBeforePinata({ fileName: 'tesis.pdf', fileSize }, 'Tamaño de archivo no válido.');
      });
    }
  });

  describe('createPinataUploadUrl › errores de Pinata', () => {
    for (const status of [401, 500]) {
      it(`con un ${status} responde "unavailable" y registra el detalle sin el JWT`, async () => {
        fetchMock = mockFetch(() => new Response('detalle de Pinata', { status }));

        await assert.rejects(run(VALID_DATA), {
          code: 'unavailable',
          message: 'No se pudo preparar la subida a IPFS. Intenta de nuevo.',
        });

        assert.equal(logError.mock.callCount(), 1);
        const logged = logError.mock.calls[0].arguments;
        assert.deepEqual(logged[1], { status, detail: 'detalle de Pinata', ...VALID_DATA });
        assert.ok(!JSON.stringify(logged).includes(JWT));
      });
    }

    for (const [label, body] of [
      ['sin data', {}],
      ['con data que no es texto', { data: { url: SIGNED_URL } }],
      ['con una URL que no es https', { data: 'http://uploads.pinata.cloud/firmada' }],
    ] as const) {
      it(`con una respuesta ${label} responde "internal"`, async () => {
        fetchMock = mockFetch(() => Response.json(body));

        await assert.rejects(run(VALID_DATA), {
          code: 'internal',
          message: 'Respuesta inesperada del servicio de IPFS.',
        });
        assert.equal(logError.mock.callCount(), 1);
      });
    }
  });

  describe('createPinataUploadUrl › configuración', () => {
    /** Llama a la función por HTTP (solo en local), para que actúe la capa que comprueba App Check. */
    async function post(headers: Record<string, string> = {}): Promise<Response> {
      const server = createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        // Lo mínimo de Express que usa firebase-functions
        Object.assign(req, {
          body: JSON.parse(Buffer.concat(chunks).toString()),
          header: (name: string) => req.headers[name.toLowerCase()],
        });
        Object.assign(res, {
          status: (code: number) => Object.assign(res, { statusCode: code }),
          send: (body: unknown) => res.end(JSON.stringify(body)),
        });
        type Handler = (req: unknown, res: unknown) => void | Promise<void>;
        await (createPinataUploadUrl as unknown as Handler)(req, res);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const response = await realFetch(`http://127.0.0.1:${port}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Connection: 'close', ...headers },
          body: JSON.stringify({ data: VALID_DATA }),
        });
        // Se lee entera antes de cerrar el servidor
        return new Response(await response.text(), { status: response.status });
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    }

    function mockVerifyToken(verify: () => Promise<unknown>) {
      return mock.method(getAppCheck(getApp()), 'verifyToken', verify as never);
    }

    it('declara el secreto PINATA_JWT', () => {
      const { secretEnvironmentVariables } = (
        createPinataUploadUrl as unknown as { __endpoint: { secretEnvironmentVariables: unknown } }
      ).__endpoint;

      assert.deepEqual(secretEnvironmentVariables, [{ key: 'PINATA_JWT' }]);
    });

    it('rechaza con 401 una petición sin token de App Check', async () => {
      const response = await post();

      assert.equal(response.status, 401);
      assert.equal(fetchMock.mock.callCount(), 0);
    });

    it('rechaza con 401 un token de App Check no válido', async () => {
      mockVerifyToken(() => Promise.reject(new Error('token no válido')));

      const response = await post({ 'X-Firebase-AppCheck': 'falso' });

      assert.equal(response.status, 401);
      assert.equal(fetchMock.mock.callCount(), 0);
    });

    it('rechaza con 401 un token de App Check ya usado, sin pedir la firma a Pinata', async () => {
      mockVerifyToken(async () => ({ appId: 'app', token: {}, alreadyConsumed: true }));

      const response = await post({ 'X-Firebase-AppCheck': 'repetido' });

      assert.equal(response.status, 401);
      // El frontend traduce este código al mensaje de App Check
      assert.equal((await response.json()).error.status, 'UNAUTHENTICATED');
      assert.equal(fetchMock.mock.callCount(), 0);
    });

    it('con un token válido responde la URL y marca el token como consumido', async () => {
      const verifyToken = mockVerifyToken(async () => ({ appId: 'app', token: {}, alreadyConsumed: false }));

      const response = await post({ 'X-Firebase-AppCheck': 'valido' });

      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        result: { url: SIGNED_URL, mimeType: 'application/pdf' },
      });
      assert.deepEqual(verifyToken.mock.calls[0].arguments, ['valido', { consume: true }]);
    });
  });
});
