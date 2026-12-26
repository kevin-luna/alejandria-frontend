import { TestBed } from '@angular/core/testing';
import {
  FileTooLargeError,
  MAX_UPLOAD_BYTES,
  PinataService,
  assertUploadSize,
} from './pinata.service';

/** Crea un File con el tamaño indicado sin reservar esa memoria. */
function fileOfSize(size: number, name = 'doc.pdf'): File {
  const file = new File(['x'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('PinataService › límite de tamaño', () => {
  let service: PinataService;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { cid: 'bafyTestCid' } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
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
  });

  it('assertUploadSize informa el tamaño y el máximo en el mensaje', () => {
    expect(() => assertUploadSize(fileOfSize(250_000_000))).toThrow(
      'El archivo pesa 250.0 MB; el máximo permitido es 100 MB.',
    );
  });
});
