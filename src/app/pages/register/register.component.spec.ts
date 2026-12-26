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

  beforeEach(() => {
    upload = vi.fn().mockResolvedValue('bafyTestCid');
    // getByHash rechaza = el hash no está registrado.
    getByHash = vi.fn().mockRejectedValue(new Error('HashNotFound'));

    TestBed.configureTestingModule({
      imports: [RegisterComponent],
      providers: [
        { provide: PinataService, useValue: { upload } },
        { provide: ContractService, useValue: { getByHash } },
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
});
