import { TestBed } from '@angular/core/testing';
import {
  FileTooLargeError,
  MAX_UPLOAD_BYTES,
  PinataService,
  assertUploadSize,
} from './pinata.service';
import { PinataUploadUrlService } from './pinata-upload-url.service';

const SIGNED_URL = 'https://uploads.pinata.cloud/v3/files/signed-test';

/** Crea un File con el tamaño indicado sin reservar esa memoria. */
function fileOfSize(size: number, name = 'doc.pdf'): File {
  const file = new File(['x'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('PinataService › límite de tamaño', () => {
  let service: PinataService;
  let fetchMock: ReturnType<typeof vi.fn>;
  let createUrl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { cid: 'bafyTestCid' } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    createUrl = vi.fn().mockResolvedValue({ url: SIGNED_URL, mimeType: 'application/pdf' });
    TestBed.configureTestingModule({
      providers: [{ provide: PinataUploadUrlService, useValue: { create: createUrl } }],
    });
    service = TestBed.inject(PinataService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('el límite es de 100 MB', () => {
    expect(MAX_UPLOAD_BYTES).toBe(100_000_000);
  });

  it('acepta un archivo de exactamente el tamaño máximo', async () => {
    const cid = await service.upload(fileOfSize(MAX_UPLOAD_BYTES));

    expect(cid).toBe('bafyTestCid');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rechaza un archivo que supera el máximo sin llamar a Pinata', async () => {
    await expect(service.upload(fileOfSize(MAX_UPLOAD_BYTES + 1))).rejects.toBeInstanceOf(
      FileTooLargeError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(createUrl).not.toHaveBeenCalled();
  });

  it('assertUploadSize informa el tamaño y el máximo en el mensaje', () => {
    expect(() => assertUploadSize(fileOfSize(250_000_000))).toThrow(
      'El archivo pesa 250.0 MB; el máximo permitido es 100 MB.',
    );
  });
});

describe('PinataService › subida con URL firmada', () => {
  let service: PinataService;
  let fetchMock: ReturnType<typeof vi.fn>;
  let createUrl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { cid: 'bafyTestCid' } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    createUrl = vi.fn().mockResolvedValue({ url: SIGNED_URL, mimeType: 'application/epub+zip' });
    TestBed.configureTestingModule({
      providers: [{ provide: PinataUploadUrlService, useValue: { create: createUrl } }],
    });
    service = TestBed.inject(PinataService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pide la URL firmada para el archivo y sube a ella sin cabecera Authorization', async () => {
    const file = new File(['contenido'], 'libro.epub'); // type vacío, como en algunos navegadores

    await service.upload(file);

    expect(createUrl).toHaveBeenCalledWith(file);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(SIGNED_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toBeUndefined();
  });

  it('envía el archivo con el MIME que devolvió la función y en la red pública', async () => {
    await service.upload(new File(['contenido'], 'libro.epub'));

    const body: FormData = fetchMock.mock.calls[0][1].body;
    const sent = body.get('file') as File;
    expect(sent.name).toBe('libro.epub');
    expect(sent.type).toBe('application/epub+zip');
    expect(body.get('network')).toBe('public');
  });

  it('propaga el error de la función sin intentar subir', async () => {
    createUrl.mockRejectedValueOnce(new Error('La app no pudo verificarse con App Check.'));

    await expect(service.upload(new File(['x'], 'doc.pdf'))).rejects.toThrow('App Check');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('informa el estado HTTP si Pinata rechaza la subida', async () => {
    fetchMock.mockResolvedValueOnce(new Response('expired', { status: 401 }));

    await expect(service.upload(new File(['x'], 'doc.pdf'))).rejects.toThrow('Pinata 401: expired');
  });
});
