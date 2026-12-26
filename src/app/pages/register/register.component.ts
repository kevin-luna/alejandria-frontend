import { Component, inject, signal } from '@angular/core';
import {
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDividerModule } from '@angular/material/divider';
import { Router } from '@angular/router';
import { ContractService } from '../../core/services/contract.service';
import { MetaMaskService } from '../../core/services/metamask.service';
import { PinataService, assertUploadSize, MAX_UPLOAD_LABEL } from '../../core/services/pinata.service';
import { ACCEPT_ATTRIBUTE, assertAllowedFileType } from '../../core/models/allowed-file-types';
import { TextNormalizer, type TextFieldKey } from '../../core/services/text-normalizer.service';
import { CertificateStateService } from '../../core/services/certificate-state.service';
import {
  PUBLICATION_TYPE_LABELS,
  PublicationType,
} from '../../core/models/publication.model';

/** Procesamiento local del archivo al seleccionarlo (no incluye la subida a IPFS). */
type UploadStep = 'idle' | 'hashing' | 'checking' | 'ready' | 'error';
type SubmitStep = 'idle' | 'uploading' | 'simulating' | 'awaiting-wallet' | 'mining' | 'done' | 'error';

const BYTES32_PATTERN = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatDividerModule,
  ],
  templateUrl: './register.component.html',
  styleUrl: './register.component.css',
})
export class RegisterComponent {
  private readonly fb = inject(FormBuilder);
  private readonly contract = inject(ContractService);
  private readonly pinata = inject(PinataService);
  private readonly normalizer = inject(TextNormalizer);
  readonly metamask = inject(MetaMaskService);

  readonly publicationTypes = Object.entries(PUBLICATION_TYPE_LABELS).map(
    ([value, label]) => ({ value: Number(value) as PublicationType, label })
  );

  readonly maxUploadLabel = MAX_UPLOAD_LABEL;
  readonly acceptedFileTypes = ACCEPT_ATTRIBUTE;
  readonly uploadStep = signal<UploadStep>('idle');
  readonly uploadError = signal<string | null>(null);
  readonly selectedFileName = signal<string | null>(null);
  readonly duplicateHash = signal<boolean>(false);
  readonly checkingHash = signal<boolean>(false);

  /**
   * Archivo listo para subir. La subida a Pinata se hace en submit(), justo antes de la
   * transacción, para no dejar archivos huérfanos si el usuario cambia de archivo o abandona
   * el formulario (ver ARCHIVOS-HUERFANOS-PINATA.md).
   */
  private selectedFile: File | null = null;
  /** CID ya obtenido para selectedFile; se reutiliza si la transacción falla y se reintenta. */
  private uploadedCid: string | null = null;

  private readonly certState = inject(CertificateStateService);
  private readonly router    = inject(Router);

  readonly submitStep  = signal<SubmitStep>('idle');
  readonly submitError = signal<string | null>(null);

  readonly form: FormGroup = this.fb.group({
    title: ['', [Validators.required, Validators.minLength(3)]],
    pubType: [null, Validators.required],
    institution: [''],
    doi: [''],
    contentHash: ['', [Validators.required, Validators.pattern(BYTES32_PATTERN)]],
    ipfsHash: [{ value: '', disabled: true }],
    authors: this.fb.array([this.buildAuthorGroup()]),
  });

  get authors(): FormArray {
    return this.form.get('authors') as FormArray;
  }

  get isSubmitting(): boolean {
    return ['uploading', 'simulating', 'awaiting-wallet', 'mining'].includes(this.submitStep());
  }

  /** El archivo seleccionado aún se está procesando (validación, hash o verificación). */
  get isProcessingFile(): boolean {
    return ['hashing', 'checking'].includes(this.uploadStep());
  }

  /**
   * El CID es opcional en el contrato (registro solo con hash manual), pero si el usuario
   * seleccionó un archivo y su procesamiento falló, no se permite registrar sin él hasta
   * que elija otro archivo o capture el hash manualmente.
   */
  get uploadFailed(): boolean {
    return this.uploadStep() === 'error';
  }

  get isBusy(): boolean {
    return this.isSubmitting || this.isProcessingFile || this.checkingHash();
  }

  get canSubmit(): boolean {
    return (
      this.form.valid &&
      !this.isBusy &&
      !this.uploadFailed &&
      !this.duplicateHash() &&
      this.metamask.isConnected()
    );
  }

  private buildAuthorGroup(): FormGroup {
    return this.fb.group({
      name: ['', Validators.required],
      address: ['', Validators.pattern(ADDRESS_PATTERN)],
    });
  }

  normalizeField(field: TextFieldKey): void {
    const ctrl = this.form.get(field);
    if (!ctrl) return;
    ctrl.setValue(this.normalizer.normalize(ctrl.value ?? '', field), { emitEvent: false });
  }

  normalizeAuthorName(index: number): void {
    const ctrl = this.authors.at(index)?.get('name');
    if (!ctrl) return;
    ctrl.setValue(this.normalizer.normalize(ctrl.value ?? '', 'authorName'), { emitEvent: false });
  }

  private normalizeAllFields(): void {
    (['title', 'institution', 'doi'] as TextFieldKey[]).forEach((f) => this.normalizeField(f));
    this.authors.controls.forEach((_, i) => this.normalizeAuthorName(i));
  }

  addAuthor(): void {
    this.authors.push(this.buildAuthorGroup());
  }

  removeAuthor(index: number): void {
    if (this.authors.length > 1) this.authors.removeAt(index);
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.selectedFileName.set(file.name);
    this.uploadStep.set('hashing');
    this.uploadError.set(null);
    this.duplicateHash.set(false);
    // Descarta el archivo y el CID anteriores: el nuevo archivo los reemplaza.
    this.selectedFile = null;
    this.uploadedCid = null;
    this.form.patchValue({ ipfsHash: '' });

    try {
      // Se valida antes de leer el archivo para no cargar en memoria archivos enormes.
      assertAllowedFileType(file);
      assertUploadSize(file);

      // Compute SHA-256 using the Web Crypto API
      const buffer = await file.arrayBuffer();
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hex = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const contentHash = `0x${hex}` as `0x${string}`;
      this.form.patchValue({ contentHash });

      // Verifica que el hash no esté registrado antes de permitir el registro
      this.uploadStep.set('checking');
      const alreadyRegistered = await this.isHashRegistered(contentHash);
      if (alreadyRegistered) {
        this.duplicateHash.set(true);
        this.uploadError.set('Este documento ya está registrado en la blockchain.');
        this.uploadStep.set('error');
        return;
      }

      // La subida a Pinata se hace al registrar (submit), no aquí.
      this.selectedFile = file;
      this.uploadStep.set('ready');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al procesar el archivo.';
      this.uploadError.set(msg);
      this.uploadStep.set('error');
    } finally {
      input.value = '';
    }
  }

  /**
   * El usuario editó el hash a mano: se abandona el flujo de archivo, de modo que el
   * registro procede solo con el hash (sin CID), que el contrato acepta.
   */
  onContentHashInput(): void {
    if (this.uploadStep() === 'idle') return;
    this.uploadStep.set('idle');
    this.uploadError.set(null);
    this.selectedFileName.set(null);
    this.selectedFile = null;
    this.uploadedCid = null;
    this.form.patchValue({ ipfsHash: '' });
  }

  async checkHashManually(): Promise<void> {
    const ctrl = this.form.get('contentHash');
    if (!ctrl || ctrl.invalid || !ctrl.value) return;

    this.duplicateHash.set(false);
    this.checkingHash.set(true);
    try {
      const alreadyRegistered = await this.isHashRegistered(ctrl.value as `0x${string}`);
      this.duplicateHash.set(alreadyRegistered);
    } finally {
      this.checkingHash.set(false);
    }
  }

  private async isHashRegistered(hash: `0x${string}`): Promise<boolean> {
    try {
      await this.contract.getByHash(hash);
      return true;
    } catch {
      return false;
    }
  }

  triggerFileInput(input: HTMLInputElement): void {
    input.click();
  }

  async submit(): Promise<void> {
    if (this.form.invalid || this.isBusy || this.uploadFailed || this.duplicateHash()) return;
    if (!this.metamask.isConnected()) {
      this.submitError.set('Conecta tu wallet MetaMask antes de registrar.');
      return;
    }

    this.normalizeAllFields();
    this.submitError.set(null);

    // El documento se sube a IPFS ahora, justo antes de la transacción.
    if (this.selectedFile && !this.uploadedCid) {
      this.submitStep.set('uploading');
      try {
        this.uploadedCid = await this.pinata.upload(this.selectedFile);
        this.form.patchValue({ ipfsHash: this.uploadedCid });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.submitError.set(`No se pudo subir el documento a IPFS: ${msg}`);
        this.submitStep.set('error');
        return;
      }
    }

    const { title, pubType, institution, doi, contentHash, ipfsHash, authors } =
      this.form.getRawValue();

    const authorNames = (authors as { name: string; address: string }[]).map(
      (a) => a.name
    );
    const authorAddresses = (authors as { name: string; address: string }[])
      .map((a) => a.address?.trim() || null)
      .map((a) => (a && ADDRESS_PATTERN.test(a) ? (a as `0x${string}`) : ('0x0000000000000000000000000000000000000000' as `0x${string}`)));

    this.submitStep.set('awaiting-wallet');

    try {
      const res = await this.contract.register(
        {
          title,
          pubType,
          institution: institution ?? '',
          doi: doi ?? '',
          contentHash: contentHash as `0x${string}`,
          ipfsHash: ipfsHash ?? '',
          authorNames,
          authorAddresses,
        },
        () => this.submitStep.set('mining'),
      );
      this.certState.set({
        publicationId:    res.publicationId,
        txHash:           res.txHash,
        title,
        pubType,
        institution:      institution ?? '',
        doi:              doi ?? '',
        contentHash,
        ipfsHash:         ipfsHash ?? '',
        authorNames,
        registrant:       this.metamask.account()!,
        registrationDate: res.registrationDate,
      });
      this.form.reset();
      this.resetAuthors();
      this.uploadStep.set('idle');
      this.selectedFileName.set(null);
      this.selectedFile = null;
      this.uploadedCid = null;
      this.router.navigate(['/certificado']);
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e);
      this.submitError.set(this.parseContractError(raw));
      this.submitStep.set('error');
    } finally {
      if (this.isSubmitting) this.submitStep.set('idle');
    }
  }

  private resetAuthors(): void {
    this.authors.clear();
    this.authors.push(this.buildAuthorGroup());
  }

  private parseContractError(msg: string): string {
    if (msg.includes('ContentHashAlreadyRegistered'))
      return 'Este documento ya fue registrado previamente (hash duplicado).';
    if (msg.includes('CidAlreadyRegistered'))
      return 'Este archivo de IPFS ya está asociado a otro registro (CID duplicado).';
    if (msg.includes('EmptyTitle'))
      return 'El título no puede estar vacío.';
    if (msg.includes('InvalidContentHash'))
      return 'El hash del contenido no es válido.';
    if (msg.includes('User rejected') || msg.includes('user rejected'))
      return 'La transacción fue rechazada desde MetaMask.';
    if (msg.includes('insufficient funds'))
      return 'Fondos insuficientes para pagar el gas.';
    if (msg.includes('Requested resource not available') || msg.includes('returned too many errors'))
      return 'El proveedor RPC de MetaMask no está disponible. Ve a MetaMask → Configuración → Redes → Sepolia y cambia el RPC URL a tu endpoint de Infura propio.';
    console.log(msg);
    return 'Error al registrar la publicación. Revisa la consola para más detalles.';
  }

  get submitStatusLabel(): string {
    switch (this.submitStep()) {
      case 'uploading':      return 'Subiendo documento a IPFS…';
      case 'simulating':     return 'Validando…';
      case 'awaiting-wallet': return 'Esperando MetaMask…';
      case 'mining':         return 'Minando transacción…';
      default:               return 'Registrar Publicación';
    }
  }
}
