import { Buffer } from 'buffer/';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import { P12Signer } from '@signpdf/signer-p12';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFSignature } from 'pdf-lib';
import type { ErrorCode } from './locale';
import { WorkspaceError } from './workspace-error';

// The upstream PKCS#12 signer expects Buffer in its runtime.
Object.assign(globalThis, { Buffer });

export type SignRequest = { pdf: File; certificate: File; password: string };
export type SignResponse = { bytes: ArrayBuffer } | { error: ErrorCode };

const signatureLength = 65536;

async function signPdf({ pdf, certificate, password }: SignRequest) {
  if (pdf.size > 20 * 1024 * 1024) throw new WorkspaceError('signPdfLimit');
  if (!/\.(p12|pfx)$/i.test(certificate.name) || certificate.size === 0 || certificate.size > 1024 * 1024) {
    throw new WorkspaceError('signCertificateFile');
  }
  const doc = await PDFDocument.load(await pdf.arrayBuffer(), { updateMetadata: false });
  const name = PDFName.of;
  const sig = name('Sig');
  const existingSignature = doc.context.enumerateIndirectObjects().some(([, object]) => object instanceof PDFDict
    && (object.has(name('ByteRange')) || object.lookup(name('FT')) === sig || object.lookup(name('Type')) === sig));
  const form = doc.catalog.lookupMaybe(name('AcroForm'), PDFDict);
  if (form?.has(name('XFA'))) throw new WorkspaceError('signUnsupportedForm');
  if (existingSignature || doc.catalog.has(name('Perms')) || doc.getForm().getFields().some((field) => field instanceof PDFSignature)) {
    throw new WorkspaceError('signExistingSignature');
  }
  if (!doc.getPageCount()) throw new WorkspaceError('noPages');

  // Give the placeholder helper direct entries even when the source uses indirect form fields.
  if (form) {
    const fields = form.lookupMaybe(name('Fields'), PDFArray);
    const flags = form.lookupMaybe(name('SigFlags'), PDFNumber);
    if (fields) form.set(name('Fields'), fields);
    if (flags) form.set(name('SigFlags'), flags);
  }
  const signingTime = new Date();
  const token = crypto.randomUUID();
  pdflibAddPlaceholder({
    pdfDoc: doc, byteRangePlaceholder: token, signatureLength, signingTime,
    name: '', contactInfo: '', location: '', reason: '', appName: 'FrondPDF',
  });
  const output = Buffer.from(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
  const rangePlaceholder = `/ByteRange [ 0 /${token} /${token} /${token} ]`;
  const marker = `${rangePlaceholder}\n/Contents `;
  const offset = output.indexOf(marker);
  if (offset < 0 || output.indexOf(marker, offset + marker.length) >= 0) throw new WorkspaceError('signFailed');

  // The byte range covers the finished PDF except for the Contents value and its delimiters.
  const gapStart = offset + marker.length;
  const gapEnd = gapStart + signatureLength + 2;
  if (output[gapStart] !== 0x3c || output[gapEnd - 1] !== 0x3e) throw new WorkspaceError('signFailed');
  const byteRange = `/ByteRange [0 ${gapStart} ${gapEnd} ${output.length - gapEnd}]`;
  if (byteRange.length > rangePlaceholder.length) throw new WorkspaceError('signFailed');
  output.write(byteRange.padEnd(rangePlaceholder.length), offset, rangePlaceholder.length, 'ascii');
  const signedContent = Buffer.concat([output.subarray(0, gapStart), output.subarray(gapEnd)]);

  let signature: string;
  try {
    const signer = new P12Signer(Buffer.from(await certificate.arrayBuffer()), { passphrase: password });
    // The browser Buffer implementation provides the methods used by P12Signer.
    const signerInput = signedContent as unknown as Parameters<P12Signer['sign']>[0];
    signature = (await signer.sign(signerInput, signingTime)).toString('hex');
  } catch {
    throw new WorkspaceError('signCertificateInvalid');
  }
  if (!signature.length || signature.length > signatureLength) throw new WorkspaceError('signCertificateInvalid');
  output.write(signature.padEnd(signatureLength, '0'), gapStart + 1, signatureLength, 'ascii');
  return new Uint8Array(output).buffer;
}

self.onmessage = async ({ data }: MessageEvent<SignRequest>) => {
  try {
    const bytes = await signPdf(data);
    self.postMessage({ bytes } satisfies SignResponse, { transfer: [bytes] });
  } catch (error) {
    self.postMessage({ error: error instanceof WorkspaceError ? error.code : 'signFailed' } satisfies SignResponse);
  }
};
