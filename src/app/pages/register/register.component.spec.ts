import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RegisterComponent } from './register.component';
import { ContractService } from '../../core/services/contract.service';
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
