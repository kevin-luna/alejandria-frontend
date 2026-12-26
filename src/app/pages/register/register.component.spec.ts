import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RegisterComponent } from './register.component';
import { ContractService } from '../../core/services/contract.service';
import { MetaMaskService } from '../../core/services/metamask.service';
import { MAX_UPLOAD_BYTES, PinataService } from '../../core/services/pinata.service';
import { TextNormalizer, TextNormalizerService } from '../../core/services/text-normalizer.service';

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

  it('procesa normalmente un archivo dentro del límite', async () => {
    await component.onFileSelected(fileSelectedEvent(fileOfSize(1024)));

    expect(upload).toHaveBeenCalledTimes(1);
    expect(component.uploadStep()).toBe('done');
    expect(component.form.get('contentHash')?.value).toMatch(/^0x[0-9a-f]{64}$/);
    expect(component.form.getRawValue().ipfsHash).toBe('bafyTestCid');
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

      expect(upload).toHaveBeenCalledTimes(1);
      expect(component.uploadStep()).toBe('done');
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
    /** Llena los campos obligatorios para que solo el archivo decida si se puede registrar. */
    function fillRequiredFields(): void {
      component.form.patchValue({ title: 'Tesis de prueba', pubType: 0 });
      component.authors.at(0).patchValue({ name: 'Ada Lovelace' });
    }

    it('el selector de archivos no permite elegir varios a la vez', () => {
      const fixture = TestBed.createComponent(RegisterComponent);
      fixture.detectChanges();
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type="file"]');

      expect(input).not.toBeNull();
      expect(input!.multiple).toBe(false);
    });

    it('sube a Pinata exactamente un archivo por selección', async () => {
      const file = fileWithContent('contenido A', 'a.pdf');

      await component.onFileSelected(fileSelectedEvent(file));

      expect(upload).toHaveBeenCalledTimes(1);
      expect(upload).toHaveBeenCalledWith(file);
    });

    it('al elegir otro archivo, el registro usa el hash y el CID del nuevo', async () => {
      fillRequiredFields();
      upload.mockResolvedValueOnce('bafyCidA').mockResolvedValueOnce('bafyCidB');

      await component.onFileSelected(fileSelectedEvent(fileWithContent('contenido A', 'a.pdf')));
      await component.onFileSelected(fileSelectedEvent(fileWithContent('contenido B', 'b.pdf')));

      const { contentHash, ipfsHash } = component.form.getRawValue();
      expect(contentHash).toBe(await sha256Hex('contenido B'));
      expect(ipfsHash).toBe('bafyCidB');
      expect(component.selectedFileName()).toBe('b.pdf');
      expect(component.canSubmit).toBe(true);
    });

    it('si falla la carga del segundo archivo, no conserva el CID del primero y bloquea el registro', async () => {
      fillRequiredFields();
      upload.mockResolvedValueOnce('bafyCidA').mockRejectedValueOnce(new Error('Pinata 500'));

      await component.onFileSelected(fileSelectedEvent(fileWithContent('contenido A', 'a.pdf')));
      expect(component.canSubmit).toBe(true);

      await component.onFileSelected(fileSelectedEvent(fileWithContent('contenido B', 'b.pdf')));

      expect(component.form.getRawValue().ipfsHash).toBe('');
      expect(component.uploadStep()).toBe('error');
      expect(component.canSubmit).toBe(false);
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
