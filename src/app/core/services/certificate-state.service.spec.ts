import { TestBed } from '@angular/core/testing';
import { CertificateStateService } from './certificate-state.service';

type CertificateData = Parameters<CertificateStateService['set']>[0];

function certificate(title: string): CertificateData {
  return {
    publicationId: 7n,
    txHash: '0xtx',
    title,
    pubType: 0,
    institution: '',
    doi: '',
    contentHash: '0x' + '1'.repeat(64),
    ipfsHash: '',
    authorNames: ['ADA LOVELACE'],
    registrant: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
    registrationDate: new Date('2026-12-25T12:00:00Z'),
  };
}

describe('CertificateStateService', () => {
  let service: CertificateStateService;

  beforeEach(() => {
    service = TestBed.inject(CertificateStateService);
  });

  it('empieza sin datos', () => {
    expect(service.data()).toBeNull();
  });

  it('guarda los datos del certificado hasta que se limpian', () => {
    const data = certificate('TESIS');

    service.set(data);
    expect(service.data()).toBe(data);

    service.clear();
    expect(service.data()).toBeNull();
  });

  it('un certificado nuevo reemplaza al anterior', () => {
    const second = certificate('SEGUNDA');
    service.set(certificate('PRIMERA'));

    service.set(second);

    expect(service.data()).toBe(second);
  });
});
