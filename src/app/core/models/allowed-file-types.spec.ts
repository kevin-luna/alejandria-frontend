import {
  ACCEPT_ATTRIBUTE,
  ALLOWED_EXTENSIONS,
  UnsupportedFileTypeError,
  assertAllowedFileType,
  isAllowedFileName,
} from './allowed-file-types';

describe('Tipos de archivo admitidos', () => {
  it('admite exactamente .pdf, .doc, .docx, .txt, .epub, .pptx, .odt y .odp', () => {
    expect([...ALLOWED_EXTENSIONS]).toEqual(['.pdf', '.doc', '.docx', '.txt', '.epub', '.pptx', '.odt', '.odp']);
    expect(ACCEPT_ATTRIBUTE).toBe('.pdf,.doc,.docx,.txt,.epub,.pptx,.odt,.odp');
  });

  it.each(['tesis.pdf', 'articulo.doc', 'capitulo.docx', 'notas.txt', 'libro.epub', 'presentacion.pptx', 'ensayo.odt', 'clase.odp'])(
    'acepta %s',
    (name) => {
      expect(isAllowedFileName(name)).toBe(true);
      expect(() => assertAllowedFileType({ name })).not.toThrow();
    },
  );

  it.each(['TESIS.PDF', 'Articulo.Docx', 'LIBRO.EPUB', 'Clase.PPTX', 'Ensayo.ODT', 'Clase.ODP', 'mi.tesis.final.pdf'])(
    'acepta %s (mayúsculas o varios puntos)',
    (name) => {
      expect(isAllowedFileName(name)).toBe(true);
    },
  );

  it.each([
    'imagen.png',
    'datos.xlsx',
    'hoja.ods',      // hoja de cálculo de LibreOffice
    'dibujo.odg',    // dibujo de LibreOffice
    'programa.exe',
    'archivo.zip',
    'sin-extension',
    'pdf',          // nombre igual a la extensión, sin punto
    'tesis.pdf.exe', // extensión real distinta
    'tesis.pdfx',
  ])('rechaza %s', (name) => {
    expect(isAllowedFileName(name)).toBe(false);
    expect(() => assertAllowedFileType({ name })).toThrow(UnsupportedFileTypeError);
  });

  it('el mensaje de error lista los formatos admitidos', () => {
    expect(() => assertAllowedFileType({ name: 'foto.jpg' })).toThrow(
      'Tipo de archivo no admitido. Usa uno de estos formatos: .pdf, .doc, .docx, .txt, .epub, .pptx, .odt, .odp.',
    );
  });
});
