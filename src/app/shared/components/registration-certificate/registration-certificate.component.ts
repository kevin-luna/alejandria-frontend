import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import QRCode from 'qrcode';
import { EnvService } from '../../../core/services/env.service';
import { PUBLICATION_TYPE_LABELS, toPublicationType } from '../../../core/models/publication.model';

export interface CertificateData {
  publicationId: bigint | null;
  txHash: string;
  title: string;
  pubType: number;
  institution: string;
  doi: string;
  contentHash: string;
  ipfsHash: string;
  authorNames: string[];
  registrant: string;
  registrationDate: Date;
}

@Component({
  selector: 'app-registration-certificate',
  standalone: true,
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './registration-certificate.component.html',
  styleUrl: './registration-certificate.component.css',
})
export class RegistrationCertificateComponent implements OnInit {
  @Input({ required: true }) data!: CertificateData;

  private readonly env = inject(EnvService);

  txQrDataUrl = signal<string | null>(null);
  ipfsQrDataUrl = signal<string | null>(null);
  qrLoading = signal(true);

  get pubTypeLabel(): string {
    return PUBLICATION_TYPE_LABELS[toPublicationType(this.data.pubType)];
  }

  get formattedDate(): string {
    return this.data.registrationDate.toLocaleDateString('es-MX', {
      year: 'numeric', month: 'long', day: 'numeric',
    });
  }

  get txUrl(): string {
    return this.env.explorerUrl ? `${this.env.explorerUrl}/tx/${this.data.txHash}` : '';
  }

  get ipfsUrl(): string {
    return this.data.ipfsHash ? `${this.env.pinataGatewayUrl}/${this.data.ipfsHash}` : '';
  }

  /** Hay transacción que enlazar, pero su QR no se pudo generar: se muestra el enlace escrito. */
  get txQrFailed(): boolean {
    return !this.qrLoading() && !!this.txUrl && !this.txQrDataUrl();
  }

  get ipfsQrFailed(): boolean {
    return !this.qrLoading() && !!this.ipfsUrl && !this.ipfsQrDataUrl();
  }

  get qrErrorMessage(): string | null {
    if (this.txQrFailed && this.ipfsQrFailed)
      return 'No se pudieron generar los códigos QR. El certificado incluye los enlaces escritos en su lugar.';
    if (this.txQrFailed)
      return 'No se pudo generar el código QR de la transacción. El certificado incluye el enlace escrito en su lugar.';
    if (this.ipfsQrFailed)
      return 'No se pudo generar el código QR del documento en IPFS. El certificado incluye el enlace escrito en su lugar.';
    return null;
  }

  async ngOnInit(): Promise<void> {
    const [txQr, ipfsQr] = await Promise.all([this.generateQr(this.txUrl), this.generateQr(this.ipfsUrl)]);
    this.txQrDataUrl.set(txQr);
    this.ipfsQrDataUrl.set(ipfsQr);
    this.qrLoading.set(false);
  }

  /** Devuelve null si no hay URL o si falla, para que el fallo de un QR no afecte al otro. */
  private async generateQr(url: string): Promise<string | null> {
    if (!url) return null;
    try {
      return await QRCode.toDataURL(url, {
        width: 148,
        margin: 1,
        color: { dark: '#1565C0', light: '#FFFFFF' },
      });
    } catch (e) {
      console.error('[Certificate] QR generation failed:', e);
      return null;
    }
  }

  print(): void {
    window.print();
  }
}
