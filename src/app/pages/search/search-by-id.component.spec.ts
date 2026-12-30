import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { HttpRequestError, TimeoutError } from 'viem';
import { SearchByIdComponent, isNetworkError, type SearchMode } from './search-by-id.component';
import { EnvService } from '../../core/services/env.service';
import { ContractService } from '../../core/services/contract.service';
import { MAX_UPLOAD_BYTES } from '../../core/services/pinata.service';

// SHA-256 de referencia (FIPS 180-2 / NIST), calculados fuera de la app.
const SHA256_ABC = '0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const SHA256_EMPTY = '0xe3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function fileWithContent(content: string, name: string): File {
  return new File([content], name);
}

/** Archivo pequeño que informa el tamaño indicado, sin reservar esa memoria. */
function fileOfSize(size: number, name = 'tesis.pdf'): File {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function inputChangeEvent(files: File[]): { event: Event; input: HTMLInputElement } {
  const input = document.createElement('input');
  input.type = 'file';
  Object.defineProperty(input, 'files', { value: files });
  return { event: { target: input } as unknown as Event, input };
}

/** jsdom no implementa DragEvent ni DataTransfer: se simula lo que usa el componente. */
function dragEvent(files: File[] = [], extra: Record<string, unknown> = {}) {
  const event = {
    preventDefault: vi.fn(),
    dataTransfer: { files, dropEffect: 'none' },
    currentTarget: null,
    relatedTarget: null,
    ...extra,
  };
  return event as typeof event & DragEvent;
}

describe('SearchByIdComponent › huella a partir de un archivo', () => {
  let component: SearchByIdComponent;
  let getByHash: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    getByHash = vi.fn().mockRejectedValue(new Error('HashNotFound'));
    TestBed.configureTestingModule({
      imports: [SearchByIdComponent],
      providers: [{ provide: ContractService, useValue: { getByHash } }],
    });
    component = TestBed.createComponent(SearchByIdComponent).componentInstance;
    component.onModeChange('hash');
  });

  function renderFileInput(): HTMLInputElement | null {
    const fixture = TestBed.createComponent(SearchByIdComponent);
    fixture.componentInstance.onModeChange('hash');
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="file"]');
  }

  describe('cálculo de la huella', () => {
    it('calcula el SHA-256 del archivo, lo pone en el campo y busca ese hash', async () => {
      await component.searchByFile(fileWithContent('abc', 'abc.txt'));

      expect(component.searchValue).toBe(SHA256_ABC);
      expect(getByHash).toHaveBeenCalledWith(SHA256_ABC);
      expect(component.hashedFileName()).toBe('abc.txt');
    });

    it('calcula el SHA-256 de un archivo vacío', async () => {
      await component.searchByFile(fileWithContent('', 'vacio.txt'));

      expect(getByHash).toHaveBeenCalledWith(SHA256_EMPTY);
    });

    it('muestra la publicación si el hash está registrado', async () => {
      const publication = { id: 7n, title: 'TESIS' };
      getByHash.mockResolvedValueOnce(publication);

      await component.searchByFile(fileWithContent('abc', 'abc.txt'));

      expect(component.publication()).toBe(publication);
      expect(component.error()).toBeNull();
    });

    it('informa si el hash no está registrado', async () => {
      await component.searchByFile(fileWithContent('abc', 'abc.txt'));

      expect(component.publication()).toBeNull();
      expect(component.error()).toBe('No existe ninguna publicación registrada con ese hash de contenido.');
    });

    it('al cambiar de modo descarta el archivo usado', async () => {
      await component.searchByFile(fileWithContent('abc', 'abc.txt'));

      component.onModeChange('doi');

      expect(component.hashedFileName()).toBeNull();
      expect(component.searchValue).toBe('');
    });
  });

  describe('extensión del archivo', () => {
    it('el selector de archivos solo ofrece los tipos admitidos', () => {
      expect(renderFileInput()?.accept).toBe('.pdf,.doc,.docx,.txt,.epub,.pptx,.odt,.odp');
    });

    it.each(['tesis.pdf', 'articulo.doc', 'capitulo.docx', 'notas.txt', 'libro.epub', 'clase.pptx', 'ensayo.odt', 'clase.odp', 'TESIS.PDF'])(
      'acepta %s',
      async (name) => {
        await component.searchByFile(fileWithContent('abc', name));

        expect(getByHash).toHaveBeenCalledWith(SHA256_ABC);
      },
    );

    it.each(['imagen.png', 'programa.exe', 'hoja.ods', 'sin-extension', 'tesis.pdf.exe'])(
      'rechaza %s sin leerlo ni buscar',
      async (name) => {
        const file = fileWithContent('abc', name);
        const readSpy = vi.spyOn(file, 'arrayBuffer');

        await component.searchByFile(file);

        expect(readSpy).not.toHaveBeenCalled();
        expect(getByHash).not.toHaveBeenCalled();
        expect(component.searchValue).toBe('');
        expect(component.error()).toContain('Tipo de archivo no admitido');
      },
    );
  });

  describe('tamaño del archivo', () => {
    it('acepta un archivo de exactamente el tamaño máximo (100 MB)', async () => {
      await component.searchByFile(fileOfSize(MAX_UPLOAD_BYTES));

      expect(getByHash).toHaveBeenCalledTimes(1);
      expect(component.error()).not.toContain('máximo permitido');
    });

    it('rechaza un archivo mayor al máximo sin leerlo ni buscar', async () => {
      const file = fileOfSize(MAX_UPLOAD_BYTES + 1);
      const readSpy = vi.spyOn(file, 'arrayBuffer');

      await component.searchByFile(file);

      expect(readSpy).not.toHaveBeenCalled();
      expect(getByHash).not.toHaveBeenCalled();
      expect(component.error()).toContain('el máximo permitido es 100 MB');
    });
  });

  describe('cantidad de archivos', () => {
    it('el selector de archivos no permite elegir varios a la vez', () => {
      const input = renderFileInput();

      expect(input).not.toBeNull();
      expect(input!.multiple).toBe(false);
    });

    it('al seleccionar varios archivos solo toma el primero', async () => {
      const { event } = inputChangeEvent([
        fileWithContent('abc', 'primero.pdf'),
        fileWithContent('otro contenido', 'segundo.pdf'),
      ]);

      await component.onFileSelected(event);

      expect(getByHash).toHaveBeenCalledTimes(1);
      expect(getByHash).toHaveBeenCalledWith(SHA256_ABC);
      expect(component.hashedFileName()).toBe('primero.pdf');
    });

    it('al soltar varios archivos solo toma el primero', async () => {
      await component.onDrop(dragEvent([
        fileWithContent('abc', 'primero.pdf'),
        fileWithContent('otro contenido', 'segundo.pdf'),
      ]));

      expect(getByHash).toHaveBeenCalledTimes(1);
      expect(getByHash).toHaveBeenCalledWith(SHA256_ABC);
      expect(component.hashedFileName()).toBe('primero.pdf');
    });

    it('si el primero de varios no es admitido, no usa los siguientes', async () => {
      await component.onDrop(dragEvent([
        fileWithContent('abc', 'imagen.png'),
        fileWithContent('abc', 'tesis.pdf'),
      ]));

      expect(getByHash).not.toHaveBeenCalled();
      expect(component.error()).toContain('Tipo de archivo no admitido');
    });

    it('limpia el selector para poder volver a elegir el mismo archivo', async () => {
      const { event, input } = inputChangeEvent([fileWithContent('abc', 'abc.txt')]);
      const valueSetter = vi.spyOn(input, 'value', 'set');

      await component.onFileSelected(event);

      expect(valueSetter).toHaveBeenCalledWith('');
    });
  });

  describe('arrastrar y soltar', () => {
    it('al arrastrar sobre la zona la resalta y permite soltar', () => {
      const event = dragEvent();

      component.onDragOver(event);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(event.dataTransfer.dropEffect).toBe('copy');
      expect(component.dragOver()).toBe(true);
    });

    it('al salir de la zona quita el resaltado', () => {
      component.onDragOver(dragEvent());

      component.onDragLeave(dragEvent([], { currentTarget: document.createElement('div') }));

      expect(component.dragOver()).toBe(false);
    });

    it('no quita el resaltado al pasar sobre un elemento dentro de la zona', () => {
      const zone = document.createElement('div');
      const child = document.createElement('span');
      zone.appendChild(child);
      component.onDragOver(dragEvent());

      component.onDragLeave(dragEvent([], { currentTarget: zone, relatedTarget: child }));

      expect(component.dragOver()).toBe(true);
    });

    it('al soltar evita que el navegador abra el archivo y quita el resaltado', async () => {
      const event = dragEvent([fileWithContent('abc', 'abc.txt')]);
      component.onDragOver(dragEvent());

      await component.onDrop(event);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(component.dragOver()).toBe(false);
      expect(getByHash).toHaveBeenCalledWith(SHA256_ABC);
    });

    it('soltar algo que no es un archivo no hace nada', async () => {
      await component.onDrop(dragEvent([]));

      expect(getByHash).not.toHaveBeenCalled();
      expect(component.error()).toBeNull();
    });

    it('ignora un archivo soltado mientras hay una búsqueda en curso', async () => {
      component.loading.set(true);

      await component.onDrop(dragEvent([fileWithContent('abc', 'abc.txt')]));

      expect(getByHash).not.toHaveBeenCalled();
    });

    it('evita que el navegador abra un archivo soltado fuera de la zona', () => {
      const event = dragEvent();

      component.preventBrowserFileOpen(event);

      expect(event.preventDefault).toHaveBeenCalled();
    });
  });
});

describe('SearchByIdComponent › búsqueda por ID', () => {
  const INVALID_ID = 'Ingresa un ID válido (número entero mayor a 0).';
  let getPublication: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    getPublication = vi.fn().mockRejectedValue(new Error('PublicationNotFound'));
    TestBed.configureTestingModule({
      imports: [SearchByIdComponent],
      providers: [{ provide: ContractService, useValue: { getPublication } }],
    });
  });

  /** Escribe en el campo real (type="number") y busca, como lo hace el usuario. */
  async function typeAndSearch(value: string): Promise<SearchByIdComponent> {
    const fixture = TestBed.createComponent(SearchByIdComponent);
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[matInput]')!;
    expect(input.type).toBe('number');
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.componentInstance.search();
    return fixture.componentInstance;
  }

  it('consulta el ID escrito y muestra la publicación', async () => {
    const publication = { id: 1n, title: 'TESIS' };
    getPublication.mockResolvedValue(publication);

    const component = await typeAndSearch('1');

    expect(getPublication).toHaveBeenCalledExactlyOnceWith(1n);
    expect(component.publication()).toBe(publication);
    expect(component.error()).toBeNull();
  });

  it.each(['', '0', '-1', '1.5', '1e21'])('rechaza "%s" sin consultar el contrato', async (value) => {
    const component = await typeAndSearch(value);

    expect(component.error()).toBe(INVALID_ID);
    expect(getPublication).not.toHaveBeenCalled();
  });

  it('conserva la precisión de un ID mayor que Number.MAX_SAFE_INTEGER', async () => {
    await typeAndSearch('9007199254740993');

    expect(getPublication).toHaveBeenCalledExactlyOnceWith(9007199254740993n);
  });
});

describe('SearchByIdComponent › modos y resultados', () => {
  const VALID_HASH = '0x' + 'aB'.repeat(32);
  const INVALID_HASH = 'Ingresa un hash válido: 0x seguido de 64 caracteres hexadecimales.';
  const PUBLICATION = {
    id: 1n,
    title: 'TESIS DE PRUEBA',
    authorNames: ['ADA LOVELACE'],
    authorAddresses: ['0x0000000000000000000000000000000000000000'],
    pubType: 0,
    registrationDate: 1_765_000_000n,
    contentHash: VALID_HASH,
    institution: '',
    doi: '',
    ipfsHash: '',
    registrant: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
    isActive: true,
  };

  let fixture: ComponentFixture<SearchByIdComponent>;
  let component: SearchByIdComponent;
  let contract: Record<'getPublication' | 'getByHash' | 'getByDoi', ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    contract = {
      getPublication: vi.fn().mockResolvedValue(PUBLICATION),
      getByHash: vi.fn().mockResolvedValue(PUBLICATION),
      getByDoi: vi.fn().mockResolvedValue(PUBLICATION),
    };
    TestBed.configureTestingModule({
      imports: [SearchByIdComponent],
      providers: [{ provide: ContractService, useValue: contract }],
    });
    fixture = TestBed.createComponent(SearchByIdComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function search(mode: SearchMode, value: string): Promise<void> {
    component.onModeChange(mode);
    component.searchValue = value;
    return component.search();
  }

  function expectNoQueries(): void {
    Object.values(contract).forEach((query) => expect(query).not.toHaveBeenCalled());
  }

  it('empieza en modo ID, sin resultado, error ni carga', () => {
    expect(component.searchMode()).toBe('id');
    expect(component.searchValue).toBe('');
    expect(component.publication()).toBeNull();
    expect(component.error()).toBeNull();
    expect(component.loading()).toBe(false);
  });

  it.each<[SearchMode, string, string, string]>([
    ['id', 'ID de Publicación', 'Ej. 1', 'tag'],
    ['hash', 'Hash de Contenido (bytes32)', 'Ej. 0x1a2b3c…', 'fingerprint'],
    ['doi', 'DOI / Identificador externo', 'Ej. 10.1000/xyz123', 'link'],
  ])('en modo %s el campo muestra su etiqueta, ejemplo e ícono', async (mode, label, placeholder, icon) => {
    component.onModeChange(mode);
    fixture.detectChanges();
    await fixture.whenStable();
    const field = (fixture.nativeElement as HTMLElement).querySelector('.search-field')!;

    expect(field.querySelector('mat-label')?.textContent?.trim()).toBe(label);
    expect(field.querySelector('input')?.placeholder).toBe(placeholder);
    expect(field.querySelector('mat-icon')?.textContent?.trim()).toBe(icon);
  });

  describe('validación', () => {
    // El campo vacío en modo ID se prueba en "búsqueda por ID".
    it.each<[string, SearchMode, string, string]>([
      ['un hash vacío', 'hash', '', INVALID_HASH],
      ['un hash de 63 dígitos', 'hash', '0x' + 'a'.repeat(63), INVALID_HASH],
      ['un hash sin 0x', 'hash', 'a'.repeat(64), INVALID_HASH],
      ['un DOI vacío', 'doi', '', 'Ingresa un DOI para buscar.'],
      ['un DOI con solo espacios', 'doi', '   ', 'Ingresa un DOI para buscar.'],
    ])('rechaza %s sin consultar el contrato', async (_label, mode, value, message) => {
      await search(mode, value);

      expect(component.error()).toBe(message);
      expect(component.loading()).toBe(false);
      expectNoQueries();
    });
  });

  describe('consulta', () => {
    it('busca un hash escrito a mano', async () => {
      await search('hash', VALID_HASH);

      expect(contract.getByHash).toHaveBeenCalledExactlyOnceWith(VALID_HASH);
      expect(component.publication()).toBe(PUBLICATION);
    });

    it('recorta los espacios alrededor del DOI', async () => {
      await search('doi', '  10.1000/Abc ');

      expect(contract.getByDoi).toHaveBeenCalledExactlyOnceWith('10.1000/Abc');
      expect(component.publication()).toBe(PUBLICATION);
    });

    it('muestra la tarjeta de la publicación encontrada', async () => {
      await search('id', '1');
      fixture.detectChanges();

      const card = (fixture.nativeElement as HTMLElement).querySelector('app-publication-card');
      expect(card?.textContent).toContain('TESIS DE PRUEBA');
    });

    it.each(['termina bien', 'falla'])('loading solo está activo durante la consulta, que %s', async (outcome) => {
      let resolve!: (value: unknown) => void;
      let reject!: (error: Error) => void;
      contract.getPublication.mockReturnValue(
        new Promise((res, rej) => {
          resolve = res;
          reject = rej;
        }),
      );

      const searching = search('id', '1');
      expect(component.loading()).toBe(true);

      if (outcome === 'falla') reject(new Error('PublicationNotFound(1)'));
      else resolve(PUBLICATION);
      await searching;

      expect(component.loading()).toBe(false);
    });

    it('una búsqueda nueva limpia el resultado anterior desde que empieza', async () => {
      await search('id', '1');
      expect(component.publication()).toBe(PUBLICATION);
      contract.getPublication.mockRejectedValue(new Error('PublicationNotFound(2)'));

      component.searchValue = '2';
      const searching = component.search();

      expect(component.publication()).toBeNull();
      await searching;
      expect(component.publication()).toBeNull();
    });

    it('una búsqueda nueva limpia el error anterior desde que empieza', async () => {
      await search('id', '0');
      expect(component.error()).not.toBeNull();

      component.searchValue = '1';
      const searching = component.search();

      expect(component.error()).toBeNull();
      await searching;
      expect(component.error()).toBeNull();
    });
  });

  describe('errores del contrato', () => {
    it('si el DOI no existe, lo muestra entre comillas', async () => {
      contract.getByDoi.mockRejectedValue(new Error('DoiNotFound("10.1000/xyz")'));

      await search('doi', '10.1000/xyz');

      expect(component.error()).toBe('No existe ninguna publicación registrada con el DOI "10.1000/xyz".');
    });

    it('un error desconocido muestra un mensaje genérico y deja el detalle en la consola', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new Error('algo salió mal');
      contract.getPublication.mockRejectedValue(error);

      await search('id', '1');

      expect(component.error()).toBe(
        'Error inesperado al consultar el contrato. Revisa la consola para más detalles.',
      );
      expect(consoleError).toHaveBeenCalledWith('[ContractService]', error);
    });
  });

  it('escribir en el campo olvida el archivo del que se calculó la huella', async () => {
    component.onModeChange('hash');
    await component.searchByFile(fileWithContent('abc', 'abc.txt'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.hashedFileName()).toBe('abc.txt');

    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.search-field input')!;
    input.value = VALID_HASH;
    input.dispatchEvent(new Event('input'));

    expect(component.hashedFileName()).toBeNull();
    expect(component.searchValue).toBe(VALID_HASH);
  });
});

describe('SearchByIdComponent › errores de conexión', () => {
  const INFURA_URL = 'https://sepolia.infura.io/v3/clave-secreta';

  function setup(env: { chainId: number; isLocalNetwork: boolean; networkName: string; rpcUrl: string }) {
    const getPublication = vi.fn();
    TestBed.configureTestingModule({
      imports: [SearchByIdComponent],
      providers: [
        { provide: ContractService, useValue: { getPublication } },
        { provide: EnvService, useValue: env },
      ],
    });
    const component = TestBed.createComponent(SearchByIdComponent).componentInstance;
    component.searchValue = '1';
    return { component, getPublication };
  }

  const sepolia = { chainId: 11155111, isLocalNetwork: false, networkName: 'Sepolia', rpcUrl: INFURA_URL };
  const local = { chainId: 31337, isLocalNetwork: true, networkName: 'Localhost', rpcUrl: 'http://127.0.0.1:8545' };

  it('en Sepolia muestra un mensaje para el usuario, sin mencionar Hardhat ni la URL del RPC', async () => {
    const { component, getPublication } = setup(sepolia);
    getPublication.mockRejectedValue(new HttpRequestError({ url: INFURA_URL }));

    await component.search();

    expect(component.error()).toBe(
      'No se pudo conectar con la red Sepolia. Revisa tu conexión a internet e inténtalo de nuevo en unos momentos.',
    );
    expect(component.error()).not.toContain('Hardhat');
    expect(component.error()).not.toContain('127.0.0.1');
    expect(component.error()).not.toContain('infura');
  });

  it('en la red local muestra el mensaje de desarrollo con la URL configurada', async () => {
    const { component, getPublication } = setup(local);
    getPublication.mockRejectedValue(new HttpRequestError({ url: local.rpcUrl }));

    await component.search();

    expect(component.error()).toBe(
      'No se pudo conectar al nodo local. Verifica que Hardhat esté corriendo en http://127.0.0.1:8545.',
    );
  });

  it('detecta el error de conexión aunque viem lo envuelva en otro error', async () => {
    const { component, getPublication } = setup(sepolia);
    const wrapped = new Error('The contract function "getPublication" reverted.', {
      cause: new HttpRequestError({ url: INFURA_URL }),
    });
    getPublication.mockRejectedValue(wrapped);

    await component.search();

    expect(component.error()).toContain('No se pudo conectar con la red Sepolia');
  });

  it('una publicación inexistente sigue mostrando su propio mensaje', async () => {
    const { component, getPublication } = setup(sepolia);
    getPublication.mockRejectedValue(new Error('PublicationNotFound(1)'));

    await component.search();

    expect(component.error()).toBe('No existe ninguna publicación con el ID 1.');
  });
});

describe('isNetworkError', () => {
  it.each([
    ['HttpRequestError de viem', new HttpRequestError({ url: 'https://rpc.example' })],
    ['TimeoutError de viem', new TimeoutError({ body: {}, url: 'https://rpc.example' })],
    ['fetch fallido (Chrome)', new TypeError('Failed to fetch')],
    ['fetch fallido (Firefox)', new TypeError('NetworkError when attempting to fetch resource.')],
    ['conexión rechazada', new Error('connect ECONNREFUSED 127.0.0.1:8545')],
    ['error envuelto', new Error('outer', { cause: new Error('inner', { cause: new TypeError('Failed to fetch') }) })],
  ])('reconoce %s', (_label, error) => {
    expect(isNetworkError(error)).toBe(true);
  });

  it.each([
    ['publicación inexistente', new Error('PublicationNotFound(1)')],
    ['hash inexistente', new Error('HashNotFound(0x12)')],
    ['error cualquiera', new Error('algo salió mal')],
    ['valor que no es un error', 'texto'],
    ['undefined', undefined],
  ])('no confunde %s con un error de conexión', (_label, error) => {
    expect(isNetworkError(error)).toBe(false);
  });
});
