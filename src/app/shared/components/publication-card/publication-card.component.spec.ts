import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PublicationCardComponent } from './publication-card.component';
import { Publication, PublicationType } from '../../../core/models/publication.model';
import { PinataService } from '../../../core/services/pinata.service';

const CONTENT_HASH = `0x12345678${'0'.repeat(48)}9abcdef0` as `0x${string}`;
const REGISTRANT = '0xABCDEF0000000000000000000000000000123456' as `0x${string}`;

function buildPublication(overrides: Partial<Publication> = {}): Publication {
  return {
    id: 42n,
    title: 'Redes neuronales en astronomía',
    authorNames: ['Ana López'],
    authorAddresses: [REGISTRANT],
    pubType: PublicationType.ARTICLE,
    // Mediodía UTC: el día es el mismo en las zonas horarias de México
    registrationDate: BigInt(Date.UTC(2026, 2, 15, 12) / 1000),
    contentHash: CONTENT_HASH,
    institution: 'UNAM',
    doi: '10.1234/abc',
    ipfsHash: 'bafyCID',
    registrant: REGISTRANT,
    isActive: true,
    ...overrides,
  };
}

describe('PublicationCardComponent', () => {
  let fixture: ComponentFixture<PublicationCardComponent>;
  const getGatewayUrl = vi.fn((cid: string) => `https://gateway.test/ipfs/${cid}`);

  async function render(overrides: Partial<Publication> = {}): Promise<HTMLElement> {
    fixture = TestBed.createComponent(PublicationCardComponent);
    fixture.componentRef.setInput('publication', buildPublication(overrides));
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  function texts(root: HTMLElement, selector: string): string[] {
    return Array.from(root.querySelectorAll(selector), (el) => el.textContent!.trim());
  }

  /** Nombres de los iconos de las filas visibles: people, account_balance (institución) y tag (DOI). */
  function rowIcons(root: HTMLElement): string[] {
    return texts(root, '.field-icon');
  }

  function metaValue(root: HTMLElement, label: string): string | undefined {
    const cell = Array.from(root.querySelectorAll('.meta-cell')).find(
      (el) => el.querySelector('.meta-label')!.textContent!.trim() === label,
    );
    return cell?.querySelector('.meta-value')?.textContent?.trim();
  }

  beforeEach(() => {
    getGatewayUrl.mockClear();
    TestBed.configureTestingModule({
      imports: [PublicationCardComponent],
      providers: [{ provide: PinataService, useValue: { getGatewayUrl } }],
    });
  });

  describe('PublicationCardComponent › encabezado', () => {
    it('muestra el ID, el título y el tipo de la publicación', async () => {
      const root = await render();

      expect(texts(root, '.pub-id')).toEqual(['#42']);
      expect(texts(root, '.pub-title')).toEqual(['Redes neuronales en astronomía']);
      expect(texts(root, 'app-pub-type-badge')).toEqual(['Artículo']);
    });

    it('no muestra "REVOCADA" en una publicación activa', async () => {
      const root = await render({ isActive: true });

      expect(root.querySelector('.badge-revoked')).toBeNull();
    });

    it('muestra "REVOCADA" en una publicación revocada', async () => {
      const root = await render({ isActive: false });

      expect(texts(root, '.badge-revoked')).toEqual(['REVOCADA']);
    });
  });

  describe('PublicationCardComponent › autores', () => {
    it('avisa de que no hay autores registrados', async () => {
      const root = await render({ authorNames: [], authorAddresses: [] });

      expect(texts(root, '.empty-field')).toEqual(['Sin autores registrados']);
      expect(root.querySelector('.author-chip')).toBeNull();
    });

    it('muestra tres autores en el orden recibido', async () => {
      const root = await render({ authorNames: ['Zoe Ruiz', 'Ana López', 'Marco Díaz'] });

      expect(texts(root, '.author-chip')).toEqual(['Zoe Ruiz', 'Ana López', 'Marco Díaz']);
      expect(root.querySelector('.empty-field')).toBeNull();
    });
  });

  describe('PublicationCardComponent › campos opcionales', () => {
    it('muestra la institución y el DOI cuando existen', async () => {
      const root = await render();

      expect(rowIcons(root)).toEqual(['people', 'account_balance', 'tag']);
      expect(root.querySelector('.card-body')!.textContent).toContain('UNAM');
      expect(texts(root, '.field-row .mono')).toEqual(['10.1234/abc']);
    });

    it('oculta solo la institución cuando está vacía', async () => {
      const root = await render({ institution: '' });

      expect(rowIcons(root)).toEqual(['people', 'tag']);
    });

    it('oculta solo el DOI cuando está vacío', async () => {
      const root = await render({ doi: '' });

      expect(rowIcons(root)).toEqual(['people', 'account_balance']);
    });
  });

  describe('PublicationCardComponent › documento en IPFS', () => {
    it('enlaza al gateway con el CID, en otra pestaña y sin exponer la página de origen', async () => {
      const root = await render({ ipfsHash: 'bafyCID' });
      const link = root.querySelector<HTMLAnchorElement>('a.btn-ipfs')!;

      expect(link.getAttribute('href')).toBe('https://gateway.test/ipfs/bafyCID');
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
      expect(root.querySelector('.no-ipfs')).toBeNull();
    });

    it('sin CID muestra un aviso en lugar del enlace', async () => {
      const root = await render({ ipfsHash: '' });

      expect(root.querySelector('a')).toBeNull();
      expect(texts(root, '.no-ipfs')).toEqual(['Sin documento adjunto en IPFS']);
      expect(getGatewayUrl).not.toHaveBeenCalled();
    });
  });

  describe('PublicationCardComponent › metadatos', () => {
    it('abrevia el hash con los 10 primeros y los 8 últimos caracteres', async () => {
      const root = await render();

      expect(metaValue(root, 'Hash SHA-256')).toBe('0x12345678…9abcdef0');
    });

    it('abrevia la dirección del registrante con los 8 primeros y los 6 últimos caracteres', async () => {
      const root = await render();

      expect(metaValue(root, 'Registrante')).toBe('0xABCDEF…123456');
    });

    it('muestra en es-MX la fecha de registro, que el contrato da en segundos', async () => {
      const root = await render();

      expect(metaValue(root, 'Fecha de registro')).toBe('15 de marzo de 2026');
    });
  });
});
