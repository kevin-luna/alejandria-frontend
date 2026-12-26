import { Injectable, inject } from '@angular/core';
import { EnvService } from './env.service';
import { PinataUploadUrlService } from './pinata-upload-url.service';

// Pinata v3 con URLs de subida firmadas: la Cloud Function `createPinataUploadUrl` firma la URL
// con el JWT (que nunca llega al navegador) y aquí solo se sube el archivo a esa URL.
// Respuesta de la subida: { data: { cid: string, name: string, ... } }

export const MAX_UPLOAD_BYTES = 100 * 1000 * 1000; // 100 MB
export const MAX_UPLOAD_LABEL = '100 MB';

export class FileTooLargeError extends Error {
  constructor(readonly size: number) {
    super(`El archivo pesa ${(size / 1_000_000).toFixed(1)} MB; el máximo permitido es ${MAX_UPLOAD_LABEL}.`);
    this.name = 'FileTooLargeError';
  }
}

export function assertUploadSize(file: Blob): void {
  if (file.size > MAX_UPLOAD_BYTES) throw new FileTooLargeError(file.size);
}

@Injectable({ providedIn: 'root' })
export class PinataService {
  private readonly env = inject(EnvService);
  private readonly uploadUrls = inject(PinataUploadUrlService);

  async upload(file: File): Promise<string> {
    assertUploadSize(file);

    const { url, mimeType } = await this.uploadUrls.create(file);

    // La URL firmada solo acepta el MIME que pidió la función; algunos navegadores dejan
    // `type` vacío (p. ej. .epub u .odt en Linux), así que se reenvía con el MIME canónico.
    const formData = new FormData();
    formData.append('file', new File([file], file.name, { type: mimeType }));
    formData.append('network', 'public'); // Pinata v3: public = pinned to IPFS network

    const response = await fetch(url, { method: 'POST', body: formData });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Pinata ${response.status}: ${detail || response.statusText}`);
    }

    const json = await response.json();
    const cid: string = json?.data?.cid;

    if (!cid) {
      throw new Error('Pinata no devolvió un CID válido en la respuesta.');
    }

    return cid;
  }

  getGatewayUrl(cid: string): string {
    if (!cid) return '';
    return `${this.env.pinataGatewayUrl}/${cid}`;
  }
}
