import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { CertificateComponent } from './certificate.component';
import { CertificateStateService } from '../../core/services/certificate-state.service';
import { EnvService } from '../../core/services/env.service';
import {
  RegistrationCertificateComponent,
  type CertificateData,
} from '../../shared/components/registration-certificate/registration-certificate.component';

@Component({ template: 'Página de registro' })
class RegisterStub {}

// Sin CID, y con una red sin explorador, el certificado no genera códigos QR.
const DATA: CertificateData = {
  publicationId: 7n,
  txHash: '0xtx',
  title: 'TESIS DE PRUEBA',
  pubType: 0,
  institution: 'UNAM',
  doi: '',
  contentHash: '0x' + '1'.repeat(64),
  ipfsHash: '',
  authorNames: ['ADA LOVELACE'],
  registrant: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  registrationDate: new Date('2026-12-25T12:00:00Z'),
};

describe('CertificateComponent', () => {
  let harness: RouterTestingHarness;
  let state: CertificateStateService;
  let router: Router;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'certificado', component: CertificateComponent },
          { path: 'registrar', component: RegisterStub },
        ]),
        { provide: EnvService, useValue: { explorerUrl: '', pinataGatewayUrl: '' } },
      ],
    });
    state = TestBed.inject(CertificateStateService);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  /** Abre la ruta y espera a que termine la redirección, si la hay. */
  async function open(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
  }

  function shownCertificate(): RegistrationCertificateComponent | null {
    const element = harness.fixture.debugElement.query(By.directive(RegistrationCertificateComponent));
    return element?.componentInstance ?? null;
  }

  it('sin datos (recarga o enlace directo) redirige a /registrar', async () => {
    await open('/certificado');

    expect(router.url).toBe('/registrar');
    expect(shownCertificate()).toBeNull();
  });

  it('con datos muestra el certificado de esa publicación', async () => {
    state.set(DATA);

    await open('/certificado');

    expect(router.url).toBe('/certificado');
    expect(shownCertificate()?.data).toBe(DATA);
    expect(harness.routeNativeElement?.textContent).toContain('TESIS DE PRUEBA');
  });

  it('limpia el estado al mostrarlo, sin quitar el certificado de la pantalla', async () => {
    state.set(DATA);
    await open('/certificado');

    harness.detectChanges();

    expect(state.data()).toBeNull();
    expect(shownCertificate()?.data).toBe(DATA);
  });

  it('al volver a entrar después de verlo redirige a /registrar', async () => {
    state.set(DATA);
    await open('/certificado');
    expect(shownCertificate()).not.toBeNull();
    await open('/registrar');

    await open('/certificado');

    expect(router.url).toBe('/registrar');
    expect(shownCertificate()).toBeNull();
  });
});
