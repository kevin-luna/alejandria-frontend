import { TestBed } from '@angular/core/testing';
import { PubTypeBadgeComponent } from './pub-type-badge.component';

describe('PubTypeBadgeComponent', () => {
  function render(pubType: number): HTMLElement {
    const fixture = TestBed.createComponent(PubTypeBadgeComponent);
    fixture.componentRef.setInput('pubType', pubType);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.badge')!;
  }

  it.each([
    [0, 'Tesis Doctoral'],
    [1, 'Tesina'],
    [2, 'Artículo'],
    [3, 'Revista'],
    [4, 'Actas'],
    [5, 'Libro'],
    [6, 'Otro'],
  ])('el tipo %i muestra "%s" con su estilo', (pubType, label) => {
    const badge = render(pubType);

    expect(badge.textContent).toBe(label);
    expect(badge.className).toBe(`badge type-${pubType}`);
  });

  it('un tipo desconocido se muestra como "Otro", con el mismo estilo', () => {
    const badge = render(7);

    expect(badge.textContent).toBe('Otro');
    expect(badge.className).toBe('badge type-6');
  });
});
