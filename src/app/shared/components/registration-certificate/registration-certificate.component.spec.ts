import { TestBed, type ComponentFixture } from '@angular/core/testing';
import QRCode from 'qrcode';
import { EnvService } from '../../../core/services/env.service';
import { RegistrationCertificateComponent, type CertificateData } from './registration-certificate.component';

vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn() } }));

const DATA: CertificateData = {
  publicationId: 7n,
  txHash: '0xabc123',
  title: 'TESIS DE PRUEBA',
  pubType: 0,
  institution: 'UNAM',
  doi: '10.1000/xyz',
  contentHash: '0x' + '1'.repeat(64),
  ipfsHash: 'bafyTestCid',
  authorNames: ['ADA LOVELACE', 'ALAN TURING'],
  registrant: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  registrationDate: new Date('2026-12-25T12:00:00Z'),
};

const GATEWAY = 'https://gateway.example/ipfs';
const SEPOLIA = { explorerUrl: 'https://sepolia.etherscan.io', pinataGatewayUrl: GATEWAY };
/** La red local de Hardhat no tiene explorador de bloques. */
const LOCAL = { explorerUrl: '', pinataGatewayUrl: GATEWAY };

const TX_URL = 'https://sepolia.etherscan.io/tx/0xabc123';
const IPFS_URL = 'https://gateway.example/ipfs/bafyTestCid';

describe('RegistrationCertificateComponent', () => {
  // toDataURL tiene varias firmas; se usa la que devuelve una promesa.
  const toDataURL = vi.mocked(QRCode.toDataURL as (text: string, options?: object) => Promise<string>);

  beforeEach(() => {
    toDataURL.mockReset();
    toDataURL.mockImplementation(async (text) => `data:image/png;qr=${text}`);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function create(data: Partial<CertificateData> = {}, env = SEPOLIA): ComponentFixture<RegistrationCertificateComponent> {
    TestBed.configureTestingModule({ providers: [{ provide: EnvService, useValue: env }] });
    const fixture = TestBed.createComponent(RegistrationCertificateComponent);
    fixture.componentRef.setInput('data', { ...DATA, ...data });
    return fixture;
  }

  /** whenStable no espera a la promesa de los QR, así que se espera al indicador de carga. */
  async function waitForQrs(fixture: ComponentFixture<RegistrationCertificateComponent>): Promise<void> {
    await vi.waitFor(() => expect(fixture.componentInstance.qrLoading()).toBe(false));
    fixture.detectChanges();
  }

  /** Renderiza el certificado y espera a que se generen los códigos QR. */
  async function render(data: Partial<CertificateData> = {}, env = SEPOLIA) {
    const fixture = create(data, env);
    fixture.detectChanges();
    await waitForQrs(fixture);
    return { component: fixture.componentInstance, element: fixture.nativeElement as HTMLElement };
  }

  /** Filas de detalles visibles: etiqueta → valor. */
  function details(element: HTMLElement): Record<string, string> {
    const rows = Array.from(element.querySelectorAll('.detail-row'));
    return Object.fromEntries(
      rows.map((row) => [
        row.querySelector('.detail-label')!.textContent!.trim(),
        row.querySelector('.detail-value')!.textContent!.trim(),
      ]),
    );
  }

  function downloadButton(element: HTMLElement): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('.btn-download')!;
  }

  describe('enlaces y códigos QR', () => {
    it('en Sepolia y con CID genera los QR de la transacción y del documento', async () => {
      const { component, element } = await render();

      expect(component.txUrl).toBe(TX_URL);
      expect(component.ipfsUrl).toBe(IPFS_URL);
      expect(toDataURL.mock.calls.map(([text]) => text)).toEqual([TX_URL, IPFS_URL]);
      expect(component.qrLoading()).toBe(false);

      const images = Array.from(element.querySelectorAll<HTMLImageElement>('.qr-img'));
      expect(images.map((img) => [img.alt, img.getAttribute('src')])).toEqual([
        ['QR transacción', `data:image/png;qr=${TX_URL}`],
        ['QR IPFS', `data:image/png;qr=${IPFS_URL}`],
      ]);
    });

    it('en la red local y sin CID no hay enlaces ni QR', async () => {
      const { component, element } = await render({ ipfsHash: '' }, LOCAL);

      expect(component.txUrl).toBe('');
      expect(component.ipfsUrl).toBe('');
      expect(toDataURL).not.toHaveBeenCalled();
      expect(component.qrLoading()).toBe(false);
      expect(element.querySelector('.qr-row')).toBeNull();
    });

    it.each<[string, Partial<CertificateData>, typeof SEPOLIA, string]>([
      ['sin CID solo muestra el QR de la transacción', { ipfsHash: '' }, SEPOLIA, 'QR transacción'],
      ['sin explorador solo muestra el QR del documento', {}, LOCAL, 'QR IPFS'],
    ])('%s', async (_label, data, env, alt) => {
      const { element } = await render(data, env);

      const images = Array.from(element.querySelectorAll<HTMLImageElement>('.qr-img'));
      expect(images.map((img) => img.alt)).toEqual([alt]);
    });

    it('la descarga se habilita cuando terminan de generarse los QR', async () => {
      const pending: ((url: string) => void)[] = [];
      toDataURL.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
      const fixture = create();
      fixture.detectChanges();
      const button = downloadButton(fixture.nativeElement);
      expect(button.disabled).toBe(true);
      expect(button.textContent).toContain('Generando códigos QR…');

      pending.forEach((resolve) => resolve('data:image/png;qr'));
      await waitForQrs(fixture);

      expect(button.disabled).toBe(false);
      expect(button.textContent).toContain('Descargar certificado');
    });

    it('si falla la generación de un QR deja de cargar', async () => {
      toDataURL.mockRejectedValue(new Error('QR demasiado grande'));
      const component = create().componentInstance;

      // Se llama directamente para capturar el rechazo: hoy ngOnInit no lo controla (ver 5.11
      // en el plan de pruebas). El test no depende de si se llega a controlar.
      await component.ngOnInit().catch(() => undefined);

      expect(component.qrLoading()).toBe(false);
      expect(component.txQrDataUrl()).toBeNull();
      expect(component.ipfsQrDataUrl()).toBeNull();
    });
  });

  describe('datos de la publicación', () => {
    it('muestra todos los datos registrados', async () => {
      const { element } = await render();

      expect(element.querySelector('.cert-pub-title')?.textContent).toBe('TESIS DE PRUEBA');
      expect(element.querySelector('.cert-id')?.textContent).toBe('Registro #7');
      expect(details(element)).toEqual({
        'Tipo de publicación': 'Tesis Doctoral',
        'Institución': 'UNAM',
        'DOI / Identificador': '10.1000/xyz',
        'Autor(es)': 'ADA LOVELACE · ALAN TURING',
        'Dirección registrante': DATA.registrant,
      });
      const proofs = Array.from(element.querySelectorAll('.proof-value'), (proof) => proof.textContent);
      expect(proofs).toEqual([DATA.contentHash, DATA.txHash]);
    });

    it('sin ID de publicación no muestra el número de registro', async () => {
      const { element } = await render({ publicationId: null });

      expect(element.querySelector('.cert-id')).toBeNull();
      expect(element.textContent).not.toContain('Registro #');
    });

    it('sin institución ni DOI oculta esas filas', async () => {
      const { element } = await render({ institution: '', doi: '' });

      expect(Object.keys(details(element))).toEqual([
        'Tipo de publicación',
        'Autor(es)',
        'Dirección registrante',
      ]);
    });

    it.each([
      ['un tipo conocido', 2, 'Artículo'],
      ['un tipo desconocido', 7, 'Otro'],
    ])('muestra el texto de %s', async (_label, pubType, expected) => {
      const { element } = await render({ pubType });

      expect(details(element)['Tipo de publicación']).toBe(expected);
    });

    it('muestra la fecha de registro en español de México', async () => {
      const { element } = await render();

      expect(element.querySelector('.cert-date')?.textContent).toBe('25 de diciembre de 2026');
    });
  });

  it('el botón de descarga abre la impresión del navegador', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const { element } = await render();

    downloadButton(element).click();

    expect(print).toHaveBeenCalledTimes(1);
  });
});
