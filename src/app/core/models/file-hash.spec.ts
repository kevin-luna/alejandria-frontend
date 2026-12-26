import { sha256OfFile } from './file-hash';

describe('sha256OfFile', () => {
  // Valores de referencia de SHA-256 (FIPS 180-2 / NIST), calculados fuera de la app.
  it('calcula el SHA-256 de "abc"', async () => {
    expect(await sha256OfFile(new Blob(['abc']))).toBe(
      '0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('calcula el SHA-256 de un archivo vacío', async () => {
    expect(await sha256OfFile(new Blob([]))).toBe(
      '0xe3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('devuelve un bytes32 en minúsculas: 0x + 64 caracteres hex', async () => {
    expect(await sha256OfFile(new Blob(['contenido cualquiera']))).toMatch(/^0x[0-9a-f]{64}$/);
  });
});
