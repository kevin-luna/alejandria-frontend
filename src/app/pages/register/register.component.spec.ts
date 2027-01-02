import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ResourceUnavailableRpcError } from 'viem';
import { RegisterComponent } from './register.component';
import { ContractService, type RegisterStep } from '../../core/services/contract.service';
import { EnvService } from '../../core/services/env.service';
import { MetaMaskService } from '../../core/services/metamask.service';
import { MAX_UPLOAD_BYTES, PinataService } from '../../core/services/pinata.service';
import { TextNormalizer, TextNormalizerService } from '../../core/services/text-normalizer.service';
import { CertificateStateService } from '../../core/services/certificate-state.service';

function fileOfSize(size: number, name = 'tesis.pdf'): File {
  const file = new File(['x'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

/** Archivo pequeño con contenido propio, para que cada uno tenga un SHA-256 distinto. */
function fileWithContent(content: string, name: string): File {
  return new File([content], name, { type: 'application/pdf' });
}

async function sha256Hex(content: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content));
  return '0x' + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function fileSelectedEvent(file: File): Event {
  const input = document.createElement('input');
  input.type = 'file';
  Object.defineProperty(input, 'files', { value: [file] });
  return { target: input } as unknown as Event;
}

describe('RegisterComponent › validación del archivo', () => {
  let component: RegisterComponent;
  let upload: ReturnType<typeof vi.fn>;
  let getByHash: ReturnType<typeof vi.fn>;
  let register: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    upload = vi.fn().mockResolvedValue('bafyTestCid');
    // getByHash rechaza = el hash no está registrado.
    getByHash = vi.fn().mockRejectedValue(new Error('HashNotFound'));
    register = vi.fn().mockResolvedValue({
      txHash: '0xtx',
      publicationId: 1n,
      registrationDate: new Date('2026-12-25T00:00:00Z'),
    });

    TestBed.configureTestingModule({
      imports: [RegisterComponent],
      providers: [
        { provide: PinataService, useValue: { upload } },
        { provide: ContractService, useValue: { getByHash, register } },
        {
          provide: MetaMaskService,
          useValue: { isConnected: signal(true), account: signal(null), connect: vi.fn() },
        },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: TextNormalizer, useClass: TextNormalizerService },
      ],
    });
    component = TestBed.createComponent(RegisterComponent).componentInstance;
  });

  /** Llena los campos obligatorios para que solo el archivo decida si se puede registrar. */
  function fillRequiredFields(): void {
    component.form.patchValue({ title: 'Tesis de prueba', pubType: 0 });
    component.authors.at(0).patchValue({ name: 'Ada Lovelace' });
  }

  it('rechaza un archivo mayor a 100 MB antes de leerlo, verificarlo o subirlo', async () => {
    const file = fileOfSize(MAX_UPLOAD_BYTES + 1);
    const readSpy = vi.spyOn(file, 'arrayBuffer');

    await component.onFileSelected(fileSelectedEvent(file));

    expect(readSpy).not.toHaveBeenCalled();
    expect(getByHash).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(component.uploadStep()).toBe('error');
    expect(component.uploadError()).toContain('el máximo permitido es 100 MB');
    expect(component.form.get('contentHash')?.value).toBe('');
    expect(component.canSubmit).toBe(false);
  });

  it('procesa normalmente un archivo dentro del límite (sin subirlo todavía)', async () => {
    await component.onFileSelected(fileSelectedEvent(fileOfSize(1024)));

    expect(component.uploadStep()).toBe('ready');
    expect(component.form.get('contentHash')?.value).toMatch(/^0x[0-9a-f]{64}$/);
    expect(upload).not.toHaveBeenCalled();
    expect(component.uploadedCid()).toBeNull();
  });

  it('el selector de archivos solo ofrece los tipos admitidos', () => {
    const fixture = TestBed.createComponent(RegisterComponent);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="file"]');

    expect(input?.accept).toBe('.pdf,.doc,.docx,.txt,.epub,.pptx,.odt,.odp');
  });

  it.each(['tesis.pdf', 'articulo.doc', 'capitulo.docx', 'notas.txt', 'libro.epub', 'presentacion.pptx', 'ensayo.odt', 'clase.odp'])(
    'procesa un archivo %s',
    async (name) => {
      await component.onFileSelected(fileSelectedEvent(fileOfSize(1024, name)));

      expect(component.uploadStep()).toBe('ready');
    },
  );

  it.each(['imagen.png', 'programa.exe', 'tesis.pdf.exe'])(
    'rechaza un archivo %s antes de leerlo, verificarlo o subirlo',
    async (name) => {
      const file = fileOfSize(1024, name);
      const readSpy = vi.spyOn(file, 'arrayBuffer');

      await component.onFileSelected(fileSelectedEvent(file));

      expect(readSpy).not.toHaveBeenCalled();
      expect(getByHash).not.toHaveBeenCalled();
      expect(upload).not.toHaveBeenCalled();
      expect(component.uploadStep()).toBe('error');
      expect(component.uploadError()).toContain('Tipo de archivo no admitido');
      expect(component.canSubmit).toBe(false);
    },
  );

  describe('cantidad de archivos', () => {
    it('el selector de archivos no permite elegir varios a la vez', () => {
      const fixture = TestBed.createComponent(RegisterComponent);
      fixture.detectChanges();
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="file"]');

      expect(input).not.toBeNull();
      expect(input!.multiple).toBe(false);
    });

    it('sube a Pinata exactamente un archivo por registro: el seleccionado', async () => {
      fillRequiredFields();
      const file = fileWithContent('contenido A', 'a.pdf');

      await component.onFileSelected(fileSelectedEvent(file));
      await component.submit();

      expect(upload).toHaveBeenCalledTimes(1);
      expect(upload).toHaveBeenCalledWith(file);
    });

    it('al elegir otro archivo, el registro usa el hash y el CID del nuevo', async () => {
      fillRequiredFields();
      const fileB = fileWithContent('contenido B', 'b.pdf');
      upload.mockResolvedValueOnce('bafyCidB');

      await component.onFileSelected(fileSelectedEvent(fileWithContent('contenido A', 'a.pdf')));
      await component.onFileSelected(fileSelectedEvent(fileB));
      expect(component.selectedFileName()).toBe('b.pdf');
      expect(component.canSubmit).toBe(true);

      await component.submit();

      expect(upload).toHaveBeenCalledTimes(1);
      expect(upload).toHaveBeenCalledWith(fileB);
      expect(register.mock.calls[0][0]).toMatchObject({
        contentHash: await sha256Hex('contenido B'),
        ipfsHash: 'bafyCidB',
      });
    });

    it('si el registro del primer archivo falla y se elige otro, no reutiliza el CID del primero', async () => {
      fillRequiredFields();
      const fileB = fileWithContent('contenido B', 'b.pdf');
      upload.mockResolvedValueOnce('bafyCidA').mockResolvedValueOnce('bafyCidB');
      register.mockRejectedValueOnce(new Error('User rejected the request'));

      await component.onFileSelected(fileSelectedEvent(fileWithContent('contenido A', 'a.pdf')));
      await component.submit();
      await component.onFileSelected(fileSelectedEvent(fileB));

      expect(component.uploadedCid()).toBeNull();

      await component.submit();

      expect(upload).toHaveBeenLastCalledWith(fileB);
      expect(register.mock.calls[1][0]).toMatchObject({
        contentHash: await sha256Hex('contenido B'),
        ipfsHash: 'bafyCidB',
      });
    });
  });

  describe('subida a IPFS al registrar (evita archivos huérfanos)', () => {
    it('no sube nada al seleccionar archivos, aunque se cambie varias veces', async () => {
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));
      await component.onFileSelected(fileSelectedEvent(fileWithContent('B', 'b.pdf')));
      await component.onFileSelected(fileSelectedEvent(fileWithContent('C', 'c.pdf')));

      expect(upload).not.toHaveBeenCalled();
    });

    it('sube el documento antes de enviar la transacción', async () => {
      fillRequiredFields();
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      await component.submit();

      expect(upload).toHaveBeenCalledTimes(1);
      expect(register).toHaveBeenCalledTimes(1);
      expect(upload.mock.invocationCallOrder[0]).toBeLessThan(register.mock.invocationCallOrder[0]);
    });

    it('muestra "Subiendo documento a IPFS…" y deshabilita el registro mientras sube', async () => {
      fillRequiredFields();
      let finishUpload!: (cid: string) => void;
      upload.mockReturnValueOnce(new Promise<string>((resolve) => (finishUpload = resolve)));
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      const submitting = component.submit();

      expect(component.submitStep()).toBe('uploading');
      expect(component.submitStatusLabel).toBe('Subiendo documento a IPFS…');
      expect(component.canSubmit).toBe(false);
      expect(register).not.toHaveBeenCalled();

      finishUpload('bafyCidA');
      await submitting;
      expect(register).toHaveBeenCalledTimes(1);
    });

    it('si la subida falla, no envía la transacción y muestra el error', async () => {
      fillRequiredFields();
      upload.mockRejectedValueOnce(new Error('Pinata 500: Internal Server Error'));
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      await component.submit();

      expect(register).not.toHaveBeenCalled();
      expect(component.submitStep()).toBe('error');
      expect(component.submitError()).toBe(
        'No se pudo subir el documento a IPFS: Pinata 500: Internal Server Error',
      );
      expect(component.uploadedCid()).toBeNull();
    });

    it('si la transacción falla y se reintenta, reutiliza el CID sin volver a subir', async () => {
      fillRequiredFields();
      upload.mockResolvedValueOnce('bafyCidA');
      register.mockRejectedValueOnce(new Error('User rejected the request'));
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      await component.submit();
      expect(component.submitError()).toBe('La transacción fue rechazada desde MetaMask.');

      await component.submit();

      expect(upload).toHaveBeenCalledTimes(1);
      expect(register).toHaveBeenCalledTimes(2);
      expect(register.mock.calls[1][0]).toMatchObject({ ipfsHash: 'bafyCidA' });
    });

    it('al registrar solo con un hash escrito a mano, no sube ningún archivo', async () => {
      fillRequiredFields();
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));
      // El usuario reemplaza el hash a mano: se abandona el archivo seleccionado.
      component.form.patchValue({ contentHash: '0x' + '1'.repeat(64) });
      component.onContentHashInput();

      await component.submit();

      expect(upload).not.toHaveBeenCalled();
      expect(register.mock.calls[0][0]).toMatchObject({
        contentHash: '0x' + '1'.repeat(64),
        ipfsHash: '',
      });
    });
  });

  describe('CID de IPFS (no es un campo del formulario)', () => {
    /** Crea el componente con su plantilla para comprobar lo que ve el usuario. */
    function render() {
      const fixture = TestBed.createComponent(RegisterComponent);
      const cmp = fixture.componentInstance;
      cmp.form.patchValue({ title: 'Tesis de prueba', pubType: 0 });
      cmp.authors.at(0).patchValue({ name: 'Ada Lovelace' });
      const note = (): HTMLElement | null => {
        fixture.detectChanges();
        return fixture.nativeElement.querySelector('[data-testid="uploaded-note"]');
      };
      return { cmp, note };
    }

    it('el formulario no tiene un control para el CID', () => {
      expect(component.form.get('ipfsHash')).toBeNull();
    });

    it('no muestra la nota de "ya subido" antes de registrar', async () => {
      const { cmp, note } = render();
      await cmp.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      expect(note()).toBeNull();
    });

    it('si la transacción falla tras subir, muestra el CID y avisa que no se volverá a subir', async () => {
      const { cmp, note } = render();
      upload.mockResolvedValueOnce('bafyCidA');
      register.mockRejectedValueOnce(new Error('User rejected the request'));
      await cmp.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      await cmp.submit();

      expect(cmp.uploadedCid()).toBe('bafyCidA');
      expect(note()?.textContent).toContain('bafyCidA');
      expect(note()?.textContent).toContain('Al reintentar no se volverá a subir.');
    });

    it('si la subida falla, no muestra la nota', async () => {
      const { cmp, note } = render();
      upload.mockRejectedValueOnce(new Error('Pinata 500: Internal Server Error'));
      await cmp.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      await cmp.submit();

      expect(cmp.submitStep()).toBe('error');
      expect(note()).toBeNull();
    });

    it('al elegir otro archivo tras el error, oculta la nota y descarta el CID', async () => {
      const { cmp, note } = render();
      register.mockRejectedValueOnce(new Error('User rejected the request'));
      await cmp.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));
      await cmp.submit();

      await cmp.onFileSelected(fileSelectedEvent(fileWithContent('B', 'b.pdf')));

      expect(cmp.uploadedCid()).toBeNull();
      expect(note()).toBeNull();
    });

    it('tras un registro correcto descarta el CID y lo pasa al certificado', async () => {
      const { cmp } = render();
      const certState = TestBed.inject(CertificateStateService);
      upload.mockResolvedValueOnce('bafyCidA');
      await cmp.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));

      await cmp.submit();

      expect(certState.data()?.ipfsHash).toBe('bafyCidA');
      expect(cmp.uploadedCid()).toBeNull();
    });
  });

  describe('el hash del formulario corresponde al archivo seleccionado', () => {
    // Valores de referencia de SHA-256 (FIPS 180-2 / NIST), calculados fuera de la app,
    // para no validar el hash con el mismo código que lo genera.
    const SHA256_ABC = '0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    const SHA256_EMPTY = '0xe3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

    it('calcula el SHA-256 del contenido del archivo', async () => {
      await component.onFileSelected(fileSelectedEvent(fileWithContent('abc', 'abc.txt')));

      expect(component.form.get('contentHash')?.value).toBe(SHA256_ABC);
    });

    it('calcula el SHA-256 de un archivo vacío', async () => {
      await component.onFileSelected(fileSelectedEvent(fileWithContent('', 'vacio.txt')));

      expect(component.form.get('contentHash')?.value).toBe(SHA256_EMPTY);
    });

    it('el hash depende del contenido, no del nombre del archivo', async () => {
      await component.onFileSelected(fileSelectedEvent(fileWithContent('abc', 'tesis.pdf')));
      const hashA = component.form.get('contentHash')?.value;

      await component.onFileSelected(fileSelectedEvent(fileWithContent('abc', 'otro-nombre.docx')));
      const hashB = component.form.get('contentHash')?.value;

      expect(hashA).toBe(SHA256_ABC);
      expect(hashB).toBe(SHA256_ABC);
    });

    it('reemplaza un hash escrito antes a mano por el del archivo', async () => {
      component.form.patchValue({ contentHash: '0x' + '1'.repeat(64) });

      await component.onFileSelected(fileSelectedEvent(fileWithContent('abc', 'abc.txt')));

      expect(component.form.get('contentHash')?.value).toBe(SHA256_ABC);
    });

    it('verifica en la blockchain el mismo hash del archivo', async () => {
      await component.onFileSelected(fileSelectedEvent(fileWithContent('abc', 'abc.txt')));

      expect(getByHash).toHaveBeenCalledWith(SHA256_ABC);
    });

    it('envía al contrato el hash y el CID del archivo seleccionado', async () => {
      upload.mockResolvedValueOnce('bafyCidAbc');
      component.form.patchValue({ title: 'Tesis de prueba', pubType: 0 });
      component.authors.at(0).patchValue({ name: 'Ada Lovelace' });

      await component.onFileSelected(fileSelectedEvent(fileWithContent('abc', 'abc.txt')));
      await component.submit();

      expect(register).toHaveBeenCalledTimes(1);
      expect(register.mock.calls[0][0]).toMatchObject({
        contentHash: SHA256_ABC,
        ipfsHash: 'bafyCidAbc',
      });
    });
  });
});

describe('RegisterComponent › formulario, wallet y envío', () => {
  const ACCOUNT = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
  const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
  const VALID_HASH = '0x' + '1'.repeat(64);
  const REGISTRATION_DATE = new Date('2026-12-25T12:00:00Z');

  let component: RegisterComponent;
  let isConnected: ReturnType<typeof signal<boolean>>;
  let upload: ReturnType<typeof vi.fn>;
  let getByHash: ReturnType<typeof vi.fn>;
  let getByDoi: ReturnType<typeof vi.fn>;
  let register: ReturnType<typeof vi.fn>;
  let navigate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    isConnected = signal(true);
    upload = vi.fn().mockResolvedValue('bafyTestCid');
    // getByHash rechaza = el hash no está registrado.
    getByHash = vi.fn().mockRejectedValue(new Error('HashNotFound'));
    // getByDoi rechaza = el DOI no está registrado.
    getByDoi = vi.fn().mockRejectedValue(new Error('DoiNotFound'));
    register = vi.fn().mockResolvedValue({
      txHash: '0xtx',
      publicationId: 7n,
      registrationDate: REGISTRATION_DATE,
    });
    navigate = vi.fn();

    TestBed.configureTestingModule({
      imports: [RegisterComponent],
      providers: [
        { provide: PinataService, useValue: { upload } },
        { provide: ContractService, useValue: { getByHash, getByDoi, register } },
        { provide: MetaMaskService, useValue: { isConnected, account: signal(ACCOUNT), connect: vi.fn() } },
        { provide: EnvService, useValue: { chainId: 11155111, isLocalNetwork: false, networkName: 'Sepolia' } },
        { provide: Router, useValue: { navigate } },
        { provide: TextNormalizer, useClass: TextNormalizerService },
      ],
    });
    component = TestBed.createComponent(RegisterComponent).componentInstance;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Deja el formulario listo para registrar solo con un hash escrito a mano. */
  function fillValidForm(): void {
    component.form.patchValue({ title: 'Tesis de prueba', pubType: 2, contentHash: VALID_HASH });
    component.authors.at(0).patchValue({ name: 'Ada Lovelace' });
  }

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  describe('formulario', () => {
    it('empieza inválido, con un autor vacío y sin poder registrar', () => {
      expect(component.form.invalid).toBe(true);
      expect(component.authors.getRawValue()).toEqual([{ name: '', address: '' }]);
      expect(component.canSubmit).toBe(false);
      expect(component.uploadStep()).toBe('idle');
    });

    it('con los campos obligatorios es válido: institución y DOI son opcionales', () => {
      fillValidForm();

      expect(component.form.get('institution')?.value).toBe('');
      expect(component.form.get('doi')?.value).toBe('');
      expect(component.form.valid).toBe(true);
      expect(component.canSubmit).toBe(true);
    });

    it('el título requiere al menos 3 caracteres', () => {
      const title = component.form.get('title')!;

      title.setValue('ab');
      expect(title.hasError('minlength')).toBe(true);

      title.setValue('abc');
      expect(title.valid).toBe(true);
    });

    it.each([
      ['63 dígitos', '0x' + 'a'.repeat(63)],
      ['65 dígitos', '0x' + 'a'.repeat(65)],
      ['64 dígitos sin 0x', 'a'.repeat(64)],
      ['un carácter no hexadecimal', '0x' + 'a'.repeat(63) + 'g'],
    ])('rechaza un hash con %s', (_label, hash) => {
      fillValidForm();

      component.form.patchValue({ contentHash: hash });

      expect(component.form.get('contentHash')?.hasError('pattern')).toBe(true);
      expect(component.canSubmit).toBe(false);
    });

    it('acepta un hash de 0x y 64 dígitos hexadecimales', () => {
      component.form.patchValue({ contentHash: '0x' + 'aB'.repeat(32) });

      expect(component.form.get('contentHash')?.valid).toBe(true);
    });

    it('sin tipo de publicación es inválido', () => {
      fillValidForm();

      component.form.patchValue({ pubType: null });

      expect(component.form.get('pubType')?.hasError('required')).toBe(true);
      expect(component.canSubmit).toBe(false);
    });

    it('ofrece los 7 tipos de publicación en orden', () => {
      expect(component.publicationTypes).toEqual([
        { value: 0, label: 'Tesis Doctoral' },
        { value: 1, label: 'Tesina' },
        { value: 2, label: 'Artículo' },
        { value: 3, label: 'Revista' },
        { value: 4, label: 'Actas' },
        { value: 5, label: 'Libro' },
        { value: 6, label: 'Otro' },
      ]);
    });
  });

  describe('autores', () => {
    it('un autor sin wallet es válido y llega al contrato con la dirección cero', async () => {
      fillValidForm();

      await component.submit();

      expect(register.mock.calls[0][0]).toMatchObject({
        authorNames: ['ADA LOVELACE'],
        authorAddresses: [ZERO_ADDRESS],
      });
    });

    it('conserva el orden de nombres y direcciones de varios autores', async () => {
      fillValidForm();
      component.addAuthor();
      component.addAuthor();
      expect(component.authors.length).toBe(3);
      component.authors.at(1).patchValue({ name: 'Alan Turing', address: ACCOUNT });
      component.authors.at(2).patchValue({ name: 'Grace Hopper' });

      await component.submit();

      expect(register.mock.calls[0][0]).toMatchObject({
        authorNames: ['ADA LOVELACE', 'ALAN TURING', 'GRACE HOPPER'],
        authorAddresses: [ZERO_ADDRESS, ACCOUNT, ZERO_ADDRESS],
      });
    });

    it('elimina el autor indicado, pero nunca el último que queda', () => {
      component.authors.at(0).patchValue({ name: 'Ada' });
      component.addAuthor();
      component.authors.at(1).patchValue({ name: 'Alan' });

      component.removeAuthor(0);
      expect(component.authors.getRawValue()).toEqual([{ name: 'Alan', address: '' }]);

      component.removeAuthor(0);
      expect(component.authors.getRawValue()).toEqual([{ name: 'Alan', address: '' }]);
    });

    it('una wallet con formato inválido invalida el formulario', () => {
      fillValidForm();

      component.authors.at(0).patchValue({ address: '0x123' });

      expect(component.authors.at(0).get('address')?.hasError('pattern')).toBe(true);
      expect(component.canSubmit).toBe(false);
    });

    it('acepta una wallet con mayúsculas y minúsculas mezcladas (checksum)', () => {
      fillValidForm();

      component.authors.at(0).patchValue({ address: ACCOUNT });

      expect(component.form.valid).toBe(true);
    });
  });

  describe('normalización', () => {
    it('al salir del campo normaliza el valor sin emitir valueChanges', () => {
      component.form.patchValue({ title: '  mi   tesis ' });
      const onChange = vi.fn();
      component.form.valueChanges.subscribe(onChange);
      component.form.get('title')!.valueChanges.subscribe(onChange);

      component.normalizeField('title');

      expect(component.form.get('title')?.value).toBe('MI TESIS');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('al registrar normaliza título, institución, DOI y todos los autores', async () => {
      fillValidForm();
      component.form.patchValue({ title: ' mi  tesis ', institution: ' unam ', doi: ' 10.1000/Abc ' });
      component.addAuthor();
      component.authors.at(1).patchValue({ name: ' alan   turing ' });

      await component.submit();

      expect(register.mock.calls[0][0]).toMatchObject({
        title: 'MI TESIS',
        institution: 'UNAM',
        doi: '10.1000/Abc',
        authorNames: ['ADA LOVELACE', 'ALAN TURING'],
      });
    });
  });

  describe('hash manual', () => {
    it('un hash ya registrado se marca como duplicado y no permite registrar', async () => {
      fillValidForm();
      getByHash.mockResolvedValue({ id: 1n });

      await component.checkHashManually();

      expect(getByHash).toHaveBeenCalledWith(VALID_HASH);
      expect(component.duplicateHash()).toBe(true);
      expect(component.canSubmit).toBe(false);
    });

    it('un hash libre quita la marca de duplicado', async () => {
      fillValidForm();
      component.duplicateHash.set(true);

      await component.checkHashManually();

      expect(component.duplicateHash()).toBe(false);
      expect(component.canSubmit).toBe(true);
    });

    it.each([
      ['vacío', ''],
      ['inválido', '0x123'],
    ])('con el hash %s no consulta el contrato', async (_label, contentHash) => {
      component.form.patchValue({ contentHash });

      await component.checkHashManually();

      expect(getByHash).not.toHaveBeenCalled();
      expect(component.checkingHash()).toBe(false);
    });

    it.each(['termina bien', 'falla'])('checkingHash solo está activo durante la consulta, que %s', async (outcome) => {
      fillValidForm();
      const query = deferred<unknown>();
      getByHash.mockReturnValue(query.promise);

      const checking = component.checkHashManually();
      expect(component.checkingHash()).toBe(true);
      expect(component.canSubmit).toBe(false);

      if (outcome === 'falla') query.reject(new Error('RPC caído'));
      else query.resolve({ id: 1n });
      await checking;

      expect(component.checkingHash()).toBe(false);
    });

    it('editar el hash tras elegir un archivo descarta el archivo y su CID', async () => {
      fillValidForm();
      register.mockRejectedValueOnce(new Error('User rejected the request'));
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));
      await component.submit();
      expect(component.uploadedCid()).toBe('bafyTestCid');

      component.onContentHashInput();

      expect(component.uploadStep()).toBe('idle');
      expect(component.selectedFileName()).toBeNull();
      expect(component.uploadedCid()).toBeNull();
    });

    it('editar el hash tras un archivo rechazado borra el error', async () => {
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'foto.png')));
      expect(component.uploadError()).not.toBeNull();

      component.onContentHashInput();

      expect(component.uploadStep()).toBe('idle');
      expect(component.uploadError()).toBeNull();
      expect(component.selectedFileName()).toBeNull();
    });

    it('editar el hash sin haber elegido un archivo no cambia el formulario', () => {
      fillValidForm();
      const before = component.form.getRawValue();

      component.onContentHashInput();

      expect(component.form.getRawValue()).toEqual(before);
      expect(component.uploadStep()).toBe('idle');
      expect(component.canSubmit).toBe(true);
    });
  });

  describe('envío', () => {
    it('sin wallet conectada pide conectarla y no sube ni registra nada', async () => {
      fillValidForm();
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));
      isConnected.set(false);

      expect(component.canSubmit).toBe(false);
      await component.submit();

      expect(component.submitError()).toBe('Conecta tu wallet MetaMask antes de registrar.');
      expect(upload).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
    });

    it.each<[string, () => void]>([
      ['el formulario es inválido', () => component.form.patchValue({ title: '' })],
      ['se está verificando el hash', () => component.checkingHash.set(true)],
      ['se está procesando el archivo', () => component.uploadStep.set('hashing')],
      ['ya hay un registro en curso', () => component.submitStep.set('mining')],
      ['el archivo no se pudo procesar', () => component.uploadStep.set('error')],
      ['el hash está duplicado', () => component.duplicateHash.set(true)],
    ])('no hace nada si %s', async (_label, arrange) => {
      fillValidForm();
      arrange();
      const stepBefore = component.submitStep();

      await component.submit();

      expect(register).not.toHaveBeenCalled();
      expect(component.submitError()).toBeNull();
      expect(component.submitStep()).toBe(stepBefore);
    });

    it('el botón informa cada paso del registro', async () => {
      fillValidForm();
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));
      const uploading = deferred<string>();
      const switchingChain = deferred<void>();
      const simulating = deferred<void>();
      const signing = deferred<void>();
      const mining = deferred<void>();
      const reachedRegister = deferred<void>();
      const reachedSimulating = deferred<void>();
      const reachedSigning = deferred<void>();
      const reachedMining = deferred<void>();
      upload.mockReturnValue(uploading.promise);
      register.mockImplementation(async (_params: unknown, onStep: (step: RegisterStep) => void) => {
        reachedRegister.resolve();
        await switchingChain.promise;
        onStep('simulating');
        reachedSimulating.resolve();
        await simulating.promise;
        onStep('awaiting-wallet');
        reachedSigning.resolve();
        await signing.promise;
        onStep('mining');
        reachedMining.resolve();
        await mining.promise;
        return { txHash: '0xtx', publicationId: 7n, registrationDate: REGISTRATION_DATE };
      });
      expect(component.submitStatusLabel).toBe('Registrar Publicación');

      const submitting = component.submit();
      expect(component.submitStatusLabel).toBe('Subiendo documento a IPFS…');

      uploading.resolve('bafyTestCid');
      await reachedRegister.promise;
      expect(component.submitStatusLabel).toBe('Esperando MetaMask…');

      switchingChain.resolve();
      await reachedSimulating.promise;
      expect(component.submitStatusLabel).toBe('Validando…');
      expect(component.isSubmitting).toBe(true);

      simulating.resolve();
      await reachedSigning.promise;
      expect(component.submitStatusLabel).toBe('Esperando MetaMask…');

      signing.resolve();
      await reachedMining.promise;
      expect(component.submitStep()).toBe('mining');
      expect(component.submitStatusLabel).toBe('Minando transacción…');

      mining.resolve();
      await submitting;
      expect(component.submitStatusLabel).toBe('Registrar Publicación');
    });

    it('tras un registro correcto pasa los datos al certificado y navega a él', async () => {
      fillValidForm();
      component.form.patchValue({ institution: 'unam', doi: '10.1000/xyz' });

      await component.submit();

      expect(TestBed.inject(CertificateStateService).data()).toEqual({
        publicationId: 7n,
        txHash: '0xtx',
        title: 'TESIS DE PRUEBA',
        pubType: 2,
        institution: 'UNAM',
        doi: '10.1000/xyz',
        contentHash: VALID_HASH,
        ipfsHash: '',
        authorNames: ['ADA LOVELACE'],
        registrant: ACCOUNT,
        registrationDate: REGISTRATION_DATE,
      });
      expect(navigate).toHaveBeenCalledExactlyOnceWith(['/certificado']);
    });

    it('tras un registro correcto reinicia el formulario con un solo autor', async () => {
      fillValidForm();
      component.addAuthor();
      component.authors.at(1).patchValue({ name: 'Alan Turing' });

      await component.submit();

      expect(component.form.getRawValue()).toEqual({
        title: null,
        pubType: null,
        institution: null,
        doi: null,
        contentHash: null,
        authors: [{ name: '', address: '' }],
      });
      expect(component.submitStep()).toBe('idle');
      expect(component.submitError()).toBeNull();
    });
  });

  describe('DOI duplicado (se comprueba antes de subir el archivo)', () => {
    const DOI = '10.1000/xyz';

    async function fillFormWithFile(doi: string): Promise<void> {
      fillValidForm();
      component.form.patchValue({ doi });
      await component.onFileSelected(fileSelectedEvent(fileWithContent('A', 'a.pdf')));
    }

    it('si el DOI ya existe avisa, sin subir el archivo ni llamar al contrato', async () => {
      await fillFormWithFile(DOI);
      getByDoi.mockResolvedValue({ id: 3n });

      await component.submit();

      expect(component.submitError()).toBe(
        'El DOI o identificador externo ya está asociado a otro registro (DOI duplicado).',
      );
      expect(component.submitStep()).toBe('error');
      expect(upload).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
    });

    it('al corregir el DOI se puede registrar con el mismo archivo', async () => {
      await fillFormWithFile(DOI);
      getByDoi.mockResolvedValueOnce({ id: 3n });
      await component.submit();

      component.form.patchValue({ doi: '10.1000/otro' });
      await component.submit();

      expect(upload).toHaveBeenCalledTimes(1);
      expect(register.mock.calls[0][0]).toMatchObject({ doi: '10.1000/otro', ipfsHash: 'bafyTestCid' });
    });

    it('consulta el DOI ya normalizado y, si está libre, sube el archivo y registra', async () => {
      await fillFormWithFile(`  ${DOI} `);

      await component.submit();

      expect(getByDoi).toHaveBeenCalledExactlyOnceWith(DOI);
      expect(getByDoi.mock.invocationCallOrder[0]).toBeLessThan(upload.mock.invocationCallOrder[0]);
      expect(register).toHaveBeenCalledTimes(1);
    });

    it('mientras lo comprueba muestra "Validando…" y no permite otro envío', async () => {
      const checking = deferred<unknown>();
      await fillFormWithFile(DOI);
      getByDoi.mockReturnValue(checking.promise);

      const submitting = component.submit();

      expect(component.submitStatusLabel).toBe('Validando…');
      expect(component.canSubmit).toBe(false);
      checking.reject(new Error('DoiNotFound'));
      await submitting;
      expect(register).toHaveBeenCalledTimes(1);
    });

    it('sin DOI no hace la consulta', async () => {
      await fillFormWithFile('');

      await component.submit();

      expect(getByDoi).not.toHaveBeenCalled();
      expect(register).toHaveBeenCalledTimes(1);
    });

    it('sin archivo no hace la consulta: no hay nada que subir y el contrato ya comprueba el DOI', async () => {
      fillValidForm();
      component.form.patchValue({ doi: DOI });

      await component.submit();

      expect(getByDoi).not.toHaveBeenCalled();
      expect(register).toHaveBeenCalledTimes(1);
    });
  });

  describe('errores del contrato', () => {
    const RPC_MESSAGE =
      'El proveedor RPC de MetaMask no está disponible. Ve a MetaMask → Configuración → Redes → Sepolia y cambia el RPC URL a tu endpoint de Infura propio.';

    it.each([
      ['ContentHashAlreadyRegistered', 'Este documento ya fue registrado previamente (hash duplicado).'],
      ['DoiAlreadyRegistered', 'El DOI o identificador externo ya está asociado a otro registro (DOI duplicado).'],
      ['CidAlreadyRegistered', 'Este archivo de IPFS ya está asociado a otro registro (CID duplicado).'],
      ['EmptyTitle', 'El título no puede estar vacío.'],
      ['InvalidContentHash', 'El hash del contenido no es válido.'],
      ['User rejected the request.', 'La transacción fue rechazada desde MetaMask.'],
      ['MetaMask: user rejected transaction', 'La transacción fue rechazada desde MetaMask.'],
      ['insufficient funds for gas', 'Fondos insuficientes para pagar el gas.'],
      ['Requested resource not available', RPC_MESSAGE],
      ['RPC endpoint returned too many errors', RPC_MESSAGE],
    ])('traduce "%s"', async (raw, expected) => {
      fillValidForm();
      register.mockRejectedValue(new Error(raw));

      await component.submit();

      expect(component.submitError()).toBe(expected);
    });

    it('en la red local, el mensaje de RPC indica revisar Hardhat y no menciona Sepolia ni Infura', async () => {
      Object.assign(TestBed.inject(EnvService), {
        isLocalNetwork: true,
        networkName: 'Localhost',
        rpcUrl: 'http://127.0.0.1:8545',
      });
      fillValidForm();
      register.mockRejectedValue(new Error('RPC endpoint returned too many errors'));

      await component.submit();

      expect(component.submitError()).toBe(
        'El proveedor RPC de MetaMask no está disponible. Verifica que Hardhat esté corriendo en http://127.0.0.1:8545 y que la red Localhost de MetaMask use esa dirección.',
      );
    });

    // Errores reales de viem: el mismo -32002 de MetaMask, que solo se distingue por el detalle.
    const PENDING_MESSAGE =
      'Ya hay una solicitud pendiente en MetaMask. Abre la extensión, respóndela e inténtalo de nuevo.';
    it.each([
      ["Request of type 'wallet_switchEthereumChain' already pending for origin https://x. Please wait.", PENDING_MESSAGE],
      ['Already processing eth_requestAccounts. Please wait.', PENDING_MESSAGE],
      ['RPC endpoint returned too many errors, retrying in 0.5 minutes.', RPC_MESSAGE],
    ])('con el código -32002 y el detalle "%s" muestra el mensaje correcto', async (detail, expected) => {
      fillValidForm();
      register.mockRejectedValue(new ResourceUnavailableRpcError(new Error(detail)));

      await component.submit();

      expect(component.submitError()).toBe(expected);
    });

    it('un error desconocido muestra un mensaje genérico, sin el detalle técnico', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => undefined);
      fillValidForm();
      register.mockRejectedValue(new Error('fallo en https://sepolia.infura.io/v3/clave-secreta'));

      await component.submit();

      expect(component.submitError()).toBe(
        'Error al registrar la publicación. Revisa la consola para más detalles.',
      );
    });

    it('tras un error conserva lo capturado, no navega y permite reintentar', async () => {
      fillValidForm();
      component.authors.at(0).patchValue({ address: ACCOUNT });
      register.mockRejectedValue(new Error('User rejected the request.'));

      await component.submit();

      expect(component.submitStep()).toBe('error');
      expect(component.form.getRawValue()).toEqual({
        title: 'TESIS DE PRUEBA',
        pubType: 2,
        institution: '',
        doi: '',
        contentHash: VALID_HASH,
        authors: [{ name: 'ADA LOVELACE', address: ACCOUNT }],
      });
      expect(TestBed.inject(CertificateStateService).data()).toBeNull();
      expect(navigate).not.toHaveBeenCalled();
      expect(component.canSubmit).toBe(true);
    });
  });
});
