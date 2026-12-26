/** Extensiones de documento que se pueden registrar (en minúsculas, con punto). */
export const ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx', '.txt', '.epub', '.pptx', '.odt', '.odp'] as const;

/** Valor para el atributo `accept` del selector de archivos. */
export const ACCEPT_ATTRIBUTE = ALLOWED_EXTENSIONS.join(',');

export class UnsupportedFileTypeError extends Error {
  constructor(readonly fileName: string) {
    super(`Tipo de archivo no admitido. Usa uno de estos formatos: ${ALLOWED_EXTENSIONS.join(', ')}.`);
    this.name = 'UnsupportedFileTypeError';
  }
}

/** Indica si el nombre del archivo termina en una extensión admitida (sin distinguir mayúsculas). */
export function isAllowedFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * El atributo `accept` solo filtra el selector del sistema: el usuario puede elegir
 * "Todos los archivos", así que el tipo se valida también al recibir el archivo.
 */
export function assertAllowedFileType(file: { name: string }): void {
  if (!isAllowedFileName(file.name)) throw new UnsupportedFileTypeError(file.name);
}
