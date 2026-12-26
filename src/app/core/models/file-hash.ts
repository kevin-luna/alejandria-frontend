/**
 * SHA-256 del contenido de un archivo, como bytes32 en hexadecimal (`0x` + 64 caracteres).
 * Es la huella que se registra en el contrato, así que el registro y la búsqueda deben
 * calcularla siempre con esta función.
 */
export async function sha256OfFile(file: Blob): Promise<`0x${string}`> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `0x${hex}`;
}
