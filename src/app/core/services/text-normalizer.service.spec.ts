import { TestBed } from '@angular/core/testing';
import { RegisterComponent } from '../../pages/register/register.component';
import { ContractService } from './contract.service';
import { PinataService } from './pinata.service';
import { TextNormalizer, TextNormalizerService, type TextFieldKey } from './text-normalizer.service';

const ALL_FIELDS: TextFieldKey[] = ['title', 'institution', 'authorName', 'doi'];

describe('TextNormalizerService › normalización', () => {
  let service: TextNormalizerService;

  beforeEach(() => {
    service = TestBed.inject(TextNormalizerService);
  });

  it.each(ALL_FIELDS)('%s: una cadena vacía sigue vacía', (field) => {
    expect(service.normalize('', field)).toBe('');
  });

  it.each(ALL_FIELDS)('%s: null y undefined se convierten en cadena vacía', (field) => {
    expect(service.normalize(null as unknown as string, field)).toBe('');
    expect(service.normalize(undefined as unknown as string, field)).toBe('');
  });

  it.each(['title', 'institution', 'authorName'] as TextFieldKey[])(
    '%s: recorta, colapsa espacios y pasa a mayúsculas',
    (field) => {
      expect(service.normalize('  tesis  de  grado ', field)).toBe('TESIS DE GRADO');
    },
  );

  it('doi: recorta y colapsa espacios sin pasar a mayúsculas', () => {
    expect(service.normalize(' 10.1000/Abc  Def ', 'doi')).toBe('10.1000/Abc Def');
  });

  it('colapsa tabuladores y saltos de línea mezclados en un solo espacio', () => {
    expect(service.normalize('tesis \t\n de\r\n\tgrado', 'title')).toBe('TESIS DE GRADO');
  });

  it('conserva los acentos y la ñ al pasar a mayúsculas', () => {
    expect(service.normalize('educación en señas', 'title')).toBe('EDUCACIÓN EN SEÑAS');
  });
});

describe('TextNormalizer › token abstracto', () => {
  it('el formulario de registro usa la implementación provista para el token', () => {
    const normalize = vi.fn().mockReturnValue('VALOR DEL DOBLE');
    TestBed.configureTestingModule({
      imports: [RegisterComponent],
      providers: [
        { provide: TextNormalizer, useValue: { normalize } },
        { provide: ContractService, useValue: {} },
        { provide: PinataService, useValue: {} },
      ],
    });
    const component = TestBed.createComponent(RegisterComponent).componentInstance;
    component.form.patchValue({ title: 'mi tesis' });

    component.normalizeField('title');

    expect(normalize).toHaveBeenCalledWith('mi tesis', 'title');
    expect(component.form.get('title')?.value).toBe('VALOR DEL DOBLE');
  });
});
