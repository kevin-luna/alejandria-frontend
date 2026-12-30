import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NavbarComponent } from './navbar.component';
import { MetaMaskService } from '../../../core/services/metamask.service';

const ACCOUNT = '0xABCDEF0000000000000000000000000000123456';

@Component({ template: '' })
class EmptyPageComponent {}

function createMetaMaskDouble() {
  return {
    status: signal<string>('disconnected'),
    account: signal<string | null>(null),
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
    formatAddress: vi.fn((address: string) => `abreviada(${address})`),
  };
}

describe('NavbarComponent', () => {
  let fixture: ComponentFixture<NavbarComponent>;
  let root: HTMLElement;
  let metamask: ReturnType<typeof createMetaMaskDouble>;

  beforeEach(async () => {
    metamask = createMetaMaskDouble();
    TestBed.configureTestingModule({
      imports: [NavbarComponent],
      providers: [
        provideRouter([
          { path: '', pathMatch: 'full', component: EmptyPageComponent },
          { path: 'buscar', component: EmptyPageComponent },
          { path: 'registrar', component: EmptyPageComponent },
        ]),
        { provide: MetaMaskService, useValue: metamask },
      ],
    });
    fixture = TestBed.createComponent(NavbarComponent);
    await fixture.whenStable();
    root = fixture.nativeElement;
  });

  async function setWallet(status: string, account: string | null = null): Promise<void> {
    metamask.account.set(account);
    metamask.status.set(status);
    await fixture.whenStable();
  }

  function walletButtons(): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll<HTMLButtonElement>('.wallet-area button'));
  }

  describe('NavbarComponent › estado de la wallet', () => {
    it('desconectado, solo ofrece "Conectar Wallet"', () => {
      expect(walletButtons()).toHaveLength(1);
      expect(walletButtons()[0].textContent).toContain('Conectar Wallet');
      expect(root.querySelector('.account-address')).toBeNull();
      expect(root.querySelector('.connecting-indicator')).toBeNull();
    });

    it('conectando, muestra el indicador de carga y ningún botón', async () => {
      await setWallet('connecting');

      const indicator = root.querySelector('.connecting-indicator')!;
      expect(indicator.textContent!.trim()).toBe('Conectando…');
      expect(indicator.querySelector('mat-spinner')).not.toBeNull();
      expect(walletButtons()).toHaveLength(0);
    });

    it('conectado, muestra la dirección abreviada y solo el botón "Desconectar"', async () => {
      await setWallet('connected', ACCOUNT);

      expect(root.querySelector('.account-address')!.textContent).toBe(`abreviada(${ACCOUNT})`);
      expect(walletButtons().map((b) => b.textContent!.trim())).toEqual(['Desconectar']);
    });

    it('vuelve a ofrecer "Conectar Wallet" al desconectarse', async () => {
      await setWallet('connected', ACCOUNT);
      await setWallet('disconnected');

      expect(root.querySelector('.account-address')).toBeNull();
      expect(root.querySelector('.btn-connect')).not.toBeNull();
    });
  });

  describe('NavbarComponent › acciones', () => {
    it('no llama a la wallet hasta que se pulsa un botón', () => {
      expect(metamask.connect).not.toHaveBeenCalled();
      expect(metamask.disconnect).not.toHaveBeenCalled();
    });

    it('"Conectar Wallet" llama a metamask.connect()', () => {
      root.querySelector<HTMLButtonElement>('.btn-connect')!.click();

      expect(metamask.connect).toHaveBeenCalledTimes(1);
      expect(metamask.disconnect).not.toHaveBeenCalled();
    });

    it('"Desconectar" llama a metamask.disconnect()', async () => {
      await setWallet('connected', ACCOUNT);

      root.querySelector<HTMLButtonElement>('.btn-disconnect')!.click();

      expect(metamask.disconnect).toHaveBeenCalledTimes(1);
      expect(metamask.connect).not.toHaveBeenCalled();
    });
  });

  describe('NavbarComponent › navegación', () => {
    function activeLinks(): string[] {
      return Array.from(root.querySelectorAll('.nav-link-active'), (a) => a.textContent!.trim());
    }

    async function navigate(url: string): Promise<void> {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    }

    it('enlaza a la portada, a /buscar y a /registrar', () => {
      const links = Array.from(root.querySelectorAll('a'), (a) => [
        a.textContent!.trim(),
        a.getAttribute('href'),
      ]);

      expect(links).toEqual([
        ['Alejandría', '/'],
        ['Buscar', '/buscar'],
        ['Registrar', '/registrar'],
      ]);
    });

    it('no marca ningún enlace en la portada', async () => {
      await navigate('/');

      expect(activeLinks()).toEqual([]);
    });

    it.each([
      ['/buscar', 'Buscar'],
      ['/registrar', 'Registrar'],
    ])('en %s marca como activo solo "%s"', async (url, label) => {
      await navigate(url);

      expect(activeLinks()).toEqual([label]);
    });

    it('cambia el enlace activo al cambiar de ruta', async () => {
      await navigate('/buscar');
      await navigate('/registrar');

      expect(activeLinks()).toEqual(['Registrar']);
    });
  });
});
