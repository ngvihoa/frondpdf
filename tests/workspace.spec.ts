import { expect, test, type Download } from '@playwright/test';
import { createHash, verify } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import forge from 'node-forge';
import { encrypt, run as runQpdf } from '@arshad-shah/qpdf-wasm';
import { unzipSync } from 'fflate';
import { decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, rgb, StandardFonts } from 'pdf-lib';

async function pdfFixture() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([201, 320]).drawText('Page one', { font });
  pdf.addPage([202, 320]).drawText('Page two', { font });
  return Buffer.from(await pdf.save());
}

async function downloadedBytes(download: Download) {
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

test('suggests an export name from the first imported file that still has pages', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const input = page.locator('input[type=file][multiple]');
  const name = page.getByRole('textbox', { name: 'File name' });
  const pdf = await pdfFixture();
  const source = (name: string) => ({ name, mimeType: 'application/pdf', buffer: pdf });
  const remove = page.getByRole('button', { name: 'Delete page 1', exact: true });
  await expect(name).toHaveValue('');
  await input.setInputFiles([source('original.pdf'), source('second.pdf')]);
  await expect(name).toHaveValue('original');
  await remove.click();
  await expect(name).toHaveValue('original');
  await remove.click();
  await expect(name).toHaveValue('second');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveValue('original');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(name).toHaveValue('second');

  await name.fill('Manual name for the old document');
  await page.getByRole('checkbox', { name: 'Select all', exact: true }).check();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(name).toHaveValue('');
  await input.setInputFiles(source('new-document.pdf'));
  await expect(name).toHaveValue('new-document');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveValue('');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(name).toHaveValue('new-document');

  await name.fill('Another manual name');
  await input.setInputFiles(source('still-using-manual.pdf'));
  await expect(page.locator('.page-card')).toHaveCount(4);
  await expect(name).toHaveValue('Another manual name');
  await name.fill('');
  await expect(name).toHaveValue('');
  await input.setInputFiles(source('added-after-clearing.pdf'));
  await expect(name).toHaveValue('new-document');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  expect((await pending).suggestedFilename()).toBe('new-document.pdf');
});

test('deletes pages in preview and restores them through workspace history', async ({ context, page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await context.setOffline(true);
  const source = await PDFDocument.create();
  source.addPage([200, 320]);
  source.addPage([350, 250]);
  source.addPage([420, 180]);
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'preview.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()),
  });
  await page.getByRole('checkbox', { name: 'Select page 2', exact: true }).check();
  await page.getByRole('button', { name: 'Preview page 2', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const preview = dialog.locator('canvas:visible');
  await expect(preview).toHaveAttribute('height', '1029');
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  await dialog.getByRole('button', { name: 'Delete page 2', exact: true }).click();
  await expect(dialog).toHaveAccessibleName('Page 2 of 2');
  await expect(preview).toHaveAttribute('height', '618');
  await expect(dialog.getByRole('button', { name: 'Next page' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(dialog).toHaveAccessibleName('Page 2 of 3');
  await expect(preview).toHaveAttribute('height', '1029');

  await dialog.getByRole('button', { name: 'Delete page 2', exact: true }).click();
  await dialog.getByRole('button', { name: 'Delete page 2', exact: true }).click();
  await expect(dialog).toHaveAccessibleName('Page 1 of 1');
  await expect(dialog.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Select page 1', exact: true })).not.toBeChecked();

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const exported = await PDFDocument.load(await downloadedBytes(await pending));
  expect(exported.getPages().map((item) => item.getWidth())).toEqual([200]);

  await page.getByRole('link', { name: 'Tiếng Việt' }).click();
  await page.getByRole('button', { name: 'Xem trước trang 1', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Hoàn tác', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Xóa trang 1', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.page-card')).toHaveCount(0);
  const undo = page.getByRole('button', { name: 'Hoàn tác', exact: true });
  await expect(undo).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.page-card')).toHaveCount(1);
});

test('previews and exports UTF-8 TXT and Markdown from PDF pages offline', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  await page.locator('input[type=file][multiple]').setInputFiles(await Promise.all(
    ['text-layout.pdf', 'scan-only.pdf'].map(async (name) => ({
      name, mimeType: 'application/pdf',
      buffer: await readFile(new URL(`./fixtures/conversions/${name}`, import.meta.url)),
    })),
  ));
  await page.getByLabel('Format').selectOption('txt');
  await page.getByRole('button', { name: 'Preview text' }).click();
  const dialog = page.getByRole('dialog', { name: 'Preview text' });
  const preview = dialog.locator('pre');
  await expect(preview).toContainText('Nguyễn Ánh, Đà Nẵng, cà phê.');
  await expect(preview).toHaveText(/LEFT-1[\s\S]*LEFT-2[\s\S]*LEFT-3[\s\S]*RIGHT-1[\s\S]*RIGHT-2[\s\S]*RIGHT-3[\s\S]*LANDSCAPE-3/);
  await expect(dialog).toContainText('Skipped 1 page without extractable text.');
  const previewedText = await preview.textContent();
  await dialog.getByRole('button', { name: 'Close' }).click();

  async function downloadText(filename: string) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download text' }).click();
    const download = await pending;
    expect(download.suggestedFilename()).toBe(filename);
    return (await downloadedBytes(download)).toString('utf8');
  }

  expect(await downloadText('text-layout.txt')).toBe(previewedText);
  await page.getByRole('button', { name: 'Move page 3 earlier' }).click();
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await page.getByLabel('Format').selectOption('md');
  await page.getByLabel('Pages to export').selectOption('ranges');
  const ranges = page.getByRole('textbox', { name: /^Page ranges/ });
  await ranges.fill('1–2');
  const markdown = await downloadText('text-layout.md');
  expect(markdown).toMatch(/^## Trang ngang\n[\s\S]*LANDSCAPE-3[\s\S]*\n---\n\n## Hồ sơ kiểm thử/);
  expect(markdown).not.toContain('LEFT-1');
  await ranges.fill('4');
  await page.getByRole('button', { name: 'Preview text' }).click();
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('Scans and images require OCR.');
  expect(requests).toEqual([]);
});

test('converts still WebP and AVIF to PDF and exports WebP pages offline', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  const fixture = (name: string) => readFile(new URL(`./fixtures/conversions/${name}`, import.meta.url));
  const webp = await fixture('transparent.webp');
  const avif = await fixture('landscape.avif');
  const input = page.locator('input[type=file][multiple]');
  await input.setInputFiles([
    { name: 'transparent.webp', mimeType: 'image/webp', buffer: webp },
    { name: 'landscape.avif', mimeType: 'image/avif', buffer: avif },
  ]);
  await page.getByRole('button', { name: 'Rotate page 2' }).click();
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await page.getByLabel('Image quality').selectOption('balanced');

  async function download(label: string, filename: string) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: label }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(filename);
    return downloadedBytes(file);
  }

  const output = await PDFDocument.load(await download('Download PDF', 'transparent.pdf'));
  expect(output.getPages().map((item) => item.getSize())).toEqual([
    { width: 225, height: 360 }, { width: 135, height: 90 },
  ]);
  const images = output.getPage(1).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
  const image = images.lookup(images.keys()[0], PDFRawStream);
  const mask = image.dict.lookup(PDFName.of('SMask'), PDFRawStream);
  const alpha = decodePDFRawStream(mask).decode();
  expect(alpha).toContain(0);
  expect(alpha).toContain(160);
  expect(alpha).toContain(255);

  await page.getByLabel('Image page size').selectOption('a4');
  await page.getByLabel('Orientation').selectOption('landscape');
  const a4 = await PDFDocument.load(await download('Download PDF', 'transparent.pdf'));
  for (const sheet of a4.getPages()) {
    expect(sheet.getWidth()).toBeCloseTo(841.89, 2);
    expect(sheet.getHeight()).toBeCloseTo(595.28, 2);
  }

  await page.getByLabel('Image page size').selectOption('original');
  await page.getByLabel('Format').selectOption('webp');
  await page.getByLabel('Image resolution').selectOption('72');
  await page.getByRole('checkbox', { name: 'Select page 1', exact: true }).check();
  await page.getByLabel('Pages to export').selectOption('selected');
  const single = await download('Download images', 'transparent.webp');
  expect(single.toString('ascii', 0, 4)).toBe('RIFF');
  expect(single.toString('ascii', 8, 12)).toBe('WEBP');

  await page.getByLabel('Pages to export').selectOption('all');
  const entries = unzipSync(await download('Download images', 'transparent.zip'));
  expect(Object.keys(entries)).toEqual(['transparent-001.webp', 'transparent-002.webp']);
  expect(Buffer.from(entries['transparent-001.webp'])).toEqual(single);
  const sizes = await page.evaluate(async (images) => Promise.all(images.map(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/webp' }));
    const size = [bitmap.width, bitmap.height];
    bitmap.close();
    return size;
  })), Object.values(entries).map((bytes) => [...bytes]));
  expect(sizes).toEqual([[225, 360], [135, 90]]);

  await input.setInputFiles({ name: 'text-layout.pdf', mimeType: 'application/pdf', buffer: await fixture('text-layout.pdf') });
  await page.getByLabel('Pages to export').selectOption('ranges');
  await page.getByRole('textbox', { name: /^Page ranges/ }).fill('5');
  const pdfPage = await download('Download images', 'transparent.webp');
  expect(pdfPage.toString('ascii', 8, 12)).toBe('WEBP');

  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      encode.call(this, callback, type === 'image/webp' ? 'image/png' : type, quality);
    };
  });
  await page.getByRole('button', { name: 'Download images' }).click();
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('Your browser could not create a WebP image.');

  for (const format of ['webp', 'avif']) {
    const name = `animated.${format}`;
    await input.setInputFiles({ name, mimeType: `image/${format}`, buffer: await fixture(name) });
    await expect(page.locator('.workspace').getByRole('alert')).toContainText(`${name} — Animated WebP and AVIF files are unsupported.`);
  }
  await expect(page.locator('.page-card')).toHaveCount(5);
  expect(requests).toEqual([]);
});

test('permanently redacts selectable text and scan pixels from the synthetic fixture offline', async ({ page, context }, testInfo) => {
  const fixture = await readFile(new URL('./fixtures/redaction-synthetic.pdf', import.meta.url));
  const source = await PDFDocument.load(fixture);
  expect(source.getSubject()).toBe('HIDDEN-METADATA-TEST-721');
  expect(source.catalog.has(PDFName.of('OCProperties'))).toBe(true);
  expect(source.catalog.has(PDFName.of('Names'))).toBe(true);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  async function extractText(bytes: Buffer) {
    const loading = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
    try {
      const reader = await loading.promise;
      return await Promise.all(Array.from({ length: reader.numPages }, async (_, index) => {
        const { items } = await (await reader.getPage(index + 1)).getTextContent();
        return items.map((item) => 'str' in item ? item.str : '').join(' ');
      }));
    } finally {
      await loading.destroy();
    }
  }
  const originalText = await extractText(fixture);
  expect(originalText[0]).toContain('DEMO-ID-431927');
  expect(originalText[1]).toContain('OCR-HIDDEN-88261');

  await page.goto('/vi/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'redaction-synthetic.pdf', mimeType: 'application/pdf', buffer: fixture,
  });
  await page.locator('.redaction-panel summary').click();
  await page.getByRole('button', { name: 'Đánh dấu vùng cần xóa' }).click();
  const editor = page.getByRole('dialog', { name: 'Xóa vĩnh viễn nội dung PDF' });
  const preview = editor.getByRole('img', { name: 'Xem trước trang để đánh dấu vùng cần xóa' });
  const exportButton = editor.getByRole('button', { name: 'Xóa nội dung và tải xuống' });
  await expect(exportButton).toBeDisabled();

  async function addRegion(left: number, top: number, right: number, bottom: number) {
    await expect(preview).toBeVisible();
    const form = editor.locator('.redaction-coordinates');
    if (await form.getAttribute('open') === null) await form.locator('summary').click();
    for (const [label, value] of [['Trái (%)', left], ['Trên (%)', top], ['Phải (%)', right], ['Dưới (%)', bottom]]) {
      await form.getByLabel(String(label), { exact: true }).fill(String(value));
    }
    await form.getByRole('button', { name: 'Thêm vùng' }).click();
  }
  await addRegion(36, 34, 73, 39);
  await expect(editor.locator('.redaction-region')).toHaveCount(1);
  await editor.getByRole('button', { name: 'Hoàn tác vùng cuối' }).click();
  await expect(editor.locator('.redaction-region')).toHaveCount(0);
  await addRegion(36, 34, 73, 39);
  await editor.getByRole('button', { name: 'Trang sau' }).click();
  await expect(preview).toBeVisible();
  const box = (await preview.boundingBox())!;
  await page.mouse.move(box.x + .10 * box.width, box.y + .32 * box.height);
  await page.mouse.down();
  await page.mouse.move(box.x + .80 * box.width, box.y + .38 * box.height, { steps: 6 });
  await page.mouse.up();
  await expect(editor.locator('.redaction-region')).toHaveCount(1);
  await addRegion(14, 51, 87, 64);
  await expect(editor.locator('.redaction-region')).toHaveCount(2);
  const pending = page.waitForEvent('download');
  await exportButton.click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('redaction-synthetic-redacted.pdf');
  const bytes = await downloadedBytes(download);
  await expect(editor.getByRole('status')).toHaveText('Đã tải PDF sau khi xóa nội dung.');
  expect(await extractText(bytes)).toEqual(['', '']);
  const output = await PDFDocument.load(bytes);
  expect(output.getPages().map((outputPage) => outputPage.getSize())).toEqual(source.getPages().map((inputPage) => inputPage.getSize()));
  expect(output.getSubject()).toBeUndefined();
  expect(output.catalog.has(PDFName.of('OCProperties'))).toBe(false);
  expect(output.catalog.has(PDFName.of('Names'))).toBe(false);
  expect(output.catalog.has(PDFName.of('AcroForm'))).toBe(false);
  const images = output.context.enumerateIndirectObjects().flatMap(([, object]) =>
    object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image') ? [object] : []);
  expect(images).toHaveLength(2);
  function pixel(image: PDFRawStream, x: number, y: number) {
    const pixels = decodePDFRawStream(image).decode();
    const width = image.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber();
    const height = image.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber();
    const index = (Math.floor(y * height) * width + Math.floor(x * width)) * 3;
    return Array.from(pixels.subarray(index, index + 3));
  }
  expect(pixel(images[0], .50, .36)).toEqual([0, 0, 0]);
  expect(pixel(images[1], .50, .35)).toEqual([0, 0, 0]);
  expect(pixel(images[1], .50, .57)).toEqual([0, 0, 0]);
  expect(pixel(images[1], .50, .70)).not.toEqual([0, 0, 0]);
  expect(images[1].dict.lookup(PDFName.of('Width'), PDFNumber).asNumber()).toBe(960);
  expect(requests).toEqual([]);
  await writeFile(testInfo.outputPath('redaction-synthetic-redacted.pdf'), bytes);
  await editor.getByRole('button', { name: 'Đóng', exact: true }).click();

  const unsafe = await PDFDocument.load(fixture);
  unsafe.getForm().createTextField('private-form-field').addToPage(unsafe.getPage(0));
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await unsafe.save()),
  });
  await page.getByLabel('PDF cần xóa nội dung').selectOption({ label: 'form.pdf' });
  await page.getByRole('button', { name: 'Đánh dấu vùng cần xóa' }).click();
  await expect(editor.getByRole('alert')).toContainText('biểu mẫu');
  await expect(exportButton).toHaveCount(0);
});

test('signs a source PDF offline and detects a change to its signed bytes', async ({ page, context }, testInfo) => {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 3600000);
  cert.validity.notAfter = new Date(Date.now() + 86400000);
  cert.setSubject([{ name: 'commonName', value: 'FrondPDF test signer' }]);
  cert.setIssuer(cert.subject.attributes);
  cert.setExtensions([{ name: 'keyUsage', digitalSignature: true }]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const password = 'fixture-certificate-key';
  const keystore = Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    algorithm: '3des',
  })).getBytes(), 'binary');
  const certificate = { name: 'signer.pfx', mimeType: 'application/x-pkcs12', buffer: keystore };
  const fixture = await PDFDocument.load(await pdfFixture());
  fixture.setTitle('Invoice amount 1000');
  const form = fixture.getForm();
  const field = form.createTextField('Customer');
  field.setText('Example Co.');
  field.addToPage(fixture.getPage(0), { x: 25, y: 40, width: 130, height: 18 });
  const fieldsName = PDFName.of('Fields');
  form.acroForm.dict.set(fieldsName, fixture.context.register(form.acroForm.dict.lookup(fieldsName, PDFArray)));
  const source = Buffer.from(await fixture.save());

  await page.goto('/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  const fileInput = page.locator('input[type=file][multiple]');
  await fileInput.setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: source });
  const panel = page.locator('.sign-panel');
  await panel.getByText('Digitally sign a source PDF', { exact: true }).click();
  await panel.getByLabel('RSA certificate and private key').setInputFiles(certificate);
  const passwordInput = panel.getByLabel('Certificate password');
  await passwordInput.fill('wrong');
  await panel.getByRole('button', { name: 'Sign and download' }).click();
  await expect(panel.getByRole('alert')).toContainText('Check the password');
  await expect(passwordInput).toHaveValue('');
  await passwordInput.fill(password);

  const pending = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Sign and download' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('invoice-signed.pdf');
  const signed = await downloadedBytes(download);
  await expect(panel.getByRole('status')).toContainText('Signed PDF downloaded');
  await expect(passwordInput).toHaveValue('');
  const output = await PDFDocument.load(signed);
  expect(output.getPageCount()).toBe(2);
  expect(output.getForm().getTextField('Customer').getText()).toBe('Example Co.');
  expect(output.getForm().getSignature('Signature1')).toBeTruthy();

  const range = /\/ByteRange\s*\[0 (\d+) (\d+) (\d+)\]/.exec(signed.toString('latin1'))!;
  const [start, end, tail] = range.slice(1).map(Number);
  expect(end + tail).toBe(signed.length);
  expect(signed[start]).toBe(0x3c);
  expect(signed[end - 1]).toBe(0x3e);
  const cms = forge.asn1.fromDer(Buffer.from(signed.toString('ascii', start + 1, end - 1), 'hex').toString('binary'), {
    parseAllBytes: false,
  });
  const children = (node: forge.asn1.Asn1) => node.value as forge.asn1.Asn1[];
  const signedData = children(children(cms)[1])[0];
  const signer = children(children(children(signedData).at(-1)!)[0]);
  const attributes = children(signer[3]);
  const digestAttribute = attributes.find((attribute) =>
    forge.asn1.derToOid(children(attribute)[0].value as string) === forge.pki.oids.messageDigest)!;
  const digest = (data: Buffer) => createHash('sha256').update(data.subarray(0, start)).update(data.subarray(end)).digest('hex');
  const expectedDigest = Buffer.from(children(children(digestAttribute)[1])[0].value as string, 'binary').toString('hex');
  expect(digest(signed)).toBe(expectedDigest);
  const attributesDer = forge.asn1.toDer(forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attributes));
  const publicCertificate = forge.pki.certificateToPem(cert);
  expect(verify('sha256', Buffer.from(attributesDer.getBytes(), 'binary'), publicCertificate,
    Buffer.from(signer[5].value as string, 'binary'))).toBe(true);

  const tampered = Buffer.from(signed);
  const originalTitle = PDFHexString.fromText('Invoice amount 1000').toString();
  const replacementTitle = PDFHexString.fromText('Invoice amount 9000').toString();
  const titleOffset = tampered.indexOf(originalTitle);
  expect(titleOffset).toBeGreaterThanOrEqual(0);
  tampered.write(replacementTitle, titleOffset, 'ascii');
  expect(digest(tampered)).not.toBe(expectedDigest);
  await writeFile(testInfo.outputPath('signed.pdf'), signed);
  await writeFile(testInfo.outputPath('tampered.pdf'), tampered);
  await writeFile(testInfo.outputPath('certificate.pem'), publicCertificate);
  expect(requests).toEqual([]);

  await fileInput.setInputFiles({ name: 'signed.pdf', mimeType: 'application/pdf', buffer: signed });
  await page.getByRole('link', { name: 'Tiếng Việt' }).click();
  await panel.getByLabel('PDF cần ký').selectOption({ label: 'signed.pdf' });
  await panel.getByLabel('Chứng thư và khóa riêng RSA').setInputFiles(certificate);
  await panel.getByRole('button', { name: 'Ký và tải xuống' }).click();
  await expect(panel.getByRole('alert')).toContainText('có chữ ký');
});

test('opens a protected PDF offline after a password retry and omits it from local drafts', async ({ context, page }) => {
  const fixture = await pdfFixture();
  const password = 'Mật khẩu thử 42!';
  const protectedPdf = await encrypt(fixture, { userPassword: password, ownerPassword: 'fixture-owner' });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Settings' }).click();
  const keepDraft = page.getByRole('checkbox', { name: 'Keep documents when reloading' });
  await keepDraft.click();
  await expect(keepDraft).toBeChecked();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  await page.locator('input[type=file]').setInputFiles([
    { name: 'locked.pdf', mimeType: 'application/pdf', buffer: Buffer.from(protectedPdf.bytes) },
    { name: 'ordinary.pdf', mimeType: 'application/pdf', buffer: fixture },
    { name: 'skip.pdf', mimeType: 'application/pdf', buffer: Buffer.from(protectedPdf.bytes) },
  ]);
  const dialog = page.getByRole('dialog', { name: 'Open protected PDF' });
  const passwordInput = dialog.getByLabel('PDF password');
  await expect(dialog).toContainText('locked.pdf');
  await expect(passwordInput).toBeFocused();
  await dialog.getByRole('button', { name: 'Open PDF' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter the current PDF password.');
  await passwordInput.fill('wrong-fixture-password');
  await passwordInput.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Incorrect password. Try again.');
  await expect(passwordInput).toHaveValue('');
  await passwordInput.fill(password);
  await passwordInput.press('Enter');
  await expect(dialog).toContainText('skip.pdf');
  await dialog.getByRole('button', { name: 'Skip file' }).click();

  const captions = page.locator('.page-grid .page-caption');
  await expect(captions).toHaveText(['locked.pdf', 'locked.pdf', 'ordinary.pdf', 'ordinary.pdf']);
  await expect(page.locator('.page-card canvas:visible')).toHaveCount(4);
  await expect(page.getByText('PDFs exported from unlocked sources are saved without password protection.')).toBeVisible();
  await page.getByRole('button', { name: 'Rotate page 1', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const outputBytes = await downloadedBytes(await pending);
  const output = await PDFDocument.load(outputBytes);
  expect(output.getPages().map((entry) => entry.getWidth())).toEqual([201, 202, 201, 202]);
  expect(output.getPage(0).getRotation().angle).toBe(90);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = getDocument({ data: new Uint8Array(outputBytes), useSystemFonts: true });
  try {
    const reader = await loading.promise;
    const contents = await (await reader.getPage(1)).getTextContent();
    expect(contents.items).toEqual(expect.arrayContaining([expect.objectContaining({ str: 'Page one' })]));
  } finally {
    await loading.destroy();
  }
  expect(requests).toEqual([]);

  await expect(page.getByText('Local draft saved', { exact: true })).toBeVisible();
  const storage = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('frondpdf-drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const fileCount = await new Promise<number>((resolve, reject) => {
        const request = db.transaction('files').objectStore('files').count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return { fileCount, session: JSON.stringify(sessionStorage), local: JSON.stringify(localStorage) };
    } finally {
      db.close();
    }
  });
  expect(storage.fileCount).toBe(1);
  expect(storage.session).not.toContain(password);
  expect(storage.local).not.toContain(password);
  await context.setOffline(false);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(captions).toHaveText(['ordinary.pdf', 'ordinary.pdf']);
});

test('honors PDF edit permissions and handles AES-128 and legacy RC4 passwords', async ({ page }) => {
  const fixture = await pdfFixture();
  const aes = await runQpdf(['--encrypt', 'reader', 'owner', '128', '--use-aes=y', '--modify=none', '--extract=n', '--',
    'source.pdf', 'protected.pdf'], { 'source.pdf': fixture });
  const rc4 = await runQpdf(['--allow-weak-crypto', '--encrypt', '', 'owner', '128', '--use-aes=n', '--',
    'source.pdf', 'protected.pdf'], { 'source.pdf': fixture });
  expect(aes.exitCode).toBe(0);
  expect(rc4.exitCode).toBe(0);
  await page.goto('/vi/', { waitUntil: 'networkidle' });
  await page.locator('input[type=file]').setInputFiles([
    { name: 'restricted.pdf', mimeType: 'application/pdf', buffer: Buffer.from(aes.files['protected.pdf']) },
    { name: 'empty-open-password.pdf', mimeType: 'application/pdf', buffer: Buffer.from(rc4.files['protected.pdf']) },
  ]);
  const dialog = page.getByRole('dialog', { name: 'Mở PDF có mật khẩu' });
  const input = dialog.getByLabel('Mật khẩu PDF');
  await input.fill('reader');
  await input.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('mật khẩu chủ sở hữu');
  await expect(page.locator('.page-card')).toHaveCount(0);
  await input.fill('owner');
  await input.press('Enter');
  await expect(page.locator('.page-grid .page-caption')).toHaveText([
    'restricted.pdf', 'restricted.pdf', 'empty-open-password.pdf', 'empty-open-password.pdf',
  ]);
  await expect(dialog).toHaveCount(0);
});

test('exports a selected page as PNG and a page range as a JPG ZIP while offline', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  await page.locator('input[type=file]').setInputFiles({
    name: 'source.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await page.getByRole('button', { name: 'Rotate page 1' }).click();
  await page.getByRole('checkbox', { name: 'Select page 1', exact: true }).check();
  await page.getByLabel('Pages to export').selectOption('selected');
  await page.getByLabel('Format').selectOption('png');
  await page.getByLabel('Image resolution').selectOption('72');

  async function downloadImages() {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download images' }).click();
    const download = await pending;
    return { name: download.suggestedFilename(), bytes: await downloadedBytes(download) };
  }

  const single = await downloadImages();
  expect(single.name).toBe('source.png');
  expect(single.bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect([single.bytes.readUInt32BE(16), single.bytes.readUInt32BE(20)]).toEqual([320, 202]);

  await page.getByLabel('Pages to export').selectOption('ranges');
  await page.getByRole('textbox', { name: /^Page ranges/ }).fill('2, 1');
  await page.getByLabel('Format').selectOption('jpg');
  await page.getByLabel('Image resolution').selectOption('150');
  const archive = await downloadImages();
  expect(archive.name).toBe('source.zip');
  const files = unzipSync(archive.bytes);
  expect(Object.keys(files)).toEqual(['source-001.jpg', 'source-002.jpg']);
  const dimensions = await page.evaluate(async (images) => {
    return Promise.all(images.map(async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: 'image/jpeg' }));
      const dimensions = [bitmap.width, bitmap.height];
      bitmap.close();
      return dimensions;
    }));
  }, Object.values(files).map((bytes) => [...bytes]));
  expect(dimensions).toEqual([[667, 421], [419, 667]]);
  expect(requests).toEqual([]);
});

test('previews and stamps selectable numbers in final order on portrait and rotated pages', async ({ context, page }) => {
  const fixture = await PDFDocument.create();
  const font = await fixture.embedFont(StandardFonts.Helvetica);
  for (const word of ['First', 'Second', 'Third']) {
    fixture.addPage([240, 360]).drawText(word, { x: 24, y: 250, font });
  }
  await page.goto('/', { waitUntil: 'networkidle' });
  await context.setOffline(true);
  await page.locator('input[type=file]').setInputFiles({
    name: 'source.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await fixture.save()),
  });
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await page.getByRole('button', { name: 'Rotate page 1' }).click();
  await page.getByRole('checkbox', { name: 'Add page numbers' }).check();
  await page.getByLabel('Number position').selectOption('bottom-right');
  await page.getByRole('spinbutton', { name: 'Starting number' }).fill('7');
  await page.getByRole('textbox', { name: /^Output pages to number/ }).fill('1, 3');
  await page.getByRole('button', { name: 'Preview page numbers' }).click();
  const dialog = page.getByRole('dialog');
  const canvas = dialog.locator('canvas:visible');
  await expect(canvas).toHaveCount(1);
  const landscape = await canvas.evaluate((element: HTMLCanvasElement) => {
    const startX = Math.floor(element.width * 0.85);
    const startY = Math.floor(element.height * 0.82);
    const pixels = element.getContext('2d')!.getImageData(startX, startY, element.width - startX, element.height - startY).data;
    return element.width > element.height && pixels.some((value, index) => index % 4 === 0 && value < 128);
  });
  expect(landscape).toBeTruthy();
  await page.getByRole('button', { name: 'Next page' }).click();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(dialog).toHaveAccessibleName('Output page 3 of 3');
  await expect(canvas).toHaveCount(1);
  expect(await canvas.evaluate((element: HTMLCanvasElement) => element.height > element.width)).toBeTruthy();
  await page.keyboard.press('Escape');

  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const rendered = getDocument({ data: new Uint8Array(await downloadedBytes(await pending)), useSystemFonts: true });
  try {
    const output = await rendered.promise;
    expect(output.numPages).toBe(3);
    for (const [index, expected] of [['Second', '7'], ['First'], ['Third', '8']].entries()) {
      const pdfPage = await output.getPage(index + 1);
      const glyphs = (await pdfPage.getTextContent()).items.flatMap((item) => 'str' in item && item.str ? [item] : []);
      expect(glyphs.map((item) => item.str)).toEqual(expected);
      if (expected.length === 2) {
        const viewport = pdfPage.getViewport({ scale: 1 });
        const [x, y] = viewport.convertToViewportPoint(glyphs[1].transform[4], glyphs[1].transform[5]);
        expect(x).toBeGreaterThan(viewport.width * 0.85);
        expect(y).toBeGreaterThan(viewport.height * 0.9);
      }
    }
  } finally {
    await rendered.destroy();
  }
});

test('previews text and image watermarks and exports only the requested pages offline', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'source.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await page.getByRole('button', { name: 'Rotate page 1' }).click();
  await page.getByRole('checkbox', { name: 'Add watermark' }).check();
  await page.getByRole('button', { name: 'Preview watermark' }).click();
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('Enter text for the watermark');
  await page.getByRole('textbox', { name: 'Watermark text' }).fill('Bản nháp');
  const pages = page.getByRole('textbox', { name: /^Output pages to watermark/ });
  await pages.fill('2');

  const dialog = page.getByRole('dialog');
  const canvas = dialog.locator('canvas:visible');
  const centerInk = () => canvas.evaluate((element: HTMLCanvasElement) => {
    const ctx = element.getContext('2d')!;
    const pixels = ctx.getImageData(element.width * .36, element.height * .42, element.width * .28, element.height * .16).data;
    return pixels.some((value, index) => index % 4 === 0 && value < 240);
  });
  await page.getByRole('button', { name: 'Preview watermark' }).click();
  await expect(canvas).toHaveCount(1);
  expect(await centerInk()).toBeFalsy();
  await dialog.getByRole('button', { name: 'Next page' }).click();
  await expect(canvas).toHaveCount(1);
  expect(await centerInk()).toBeTruthy();
  await page.keyboard.press('Escape');

  async function downloadPdf() {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    return downloadedBytes(await pending);
  }
  const textExport = await PDFDocument.load(await downloadPdf());
  const xObjects = (document: PDFDocument, index: number) =>
    document.getPage(index).node.Resources()!.lookupMaybe(PDFName.of('XObject'), PDFDict);
  expect(xObjects(textExport, 0)?.keys() ?? []).toHaveLength(0);
  expect(xObjects(textExport, 1)?.keys()).toHaveLength(1);

  const png = await page.evaluate(() => {
    const image = document.createElement('canvas');
    image.width = 32;
    image.height = 24;
    const drawing = image.getContext('2d')!;
    drawing.fillStyle = '#e42632';
    drawing.fillRect(0, 0, 16, 24);
    return image.toDataURL().split(',')[1];
  });
  await page.getByLabel('Watermark type').selectOption('image');
  await page.getByLabel(/^Watermark image/).setInputFiles({
    name: 'stamp.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.getByText('stamp.png')).toBeVisible();
  await page.getByLabel('Watermark position').selectOption('top-right');
  await page.getByRole('slider', { name: 'Watermark opacity' }).press('End');
  await page.getByRole('slider', { name: 'Watermark opacity' }).press('ArrowLeft');
  await expect(page.getByRole('slider', { name: 'Watermark opacity' })).toHaveAttribute('aria-valuetext', '99%');
  await pages.fill('1');
  const outputBytes = await downloadPdf();
  const imageExport = await PDFDocument.load(outputBytes);
  expect(imageExport.getPages().map((entry) => entry.getSize())).toEqual([{ width: 201, height: 320 }, { width: 202, height: 320 }]);
  expect(imageExport.getPage(0).getRotation().angle).toBe(90);
  expect(xObjects(imageExport, 1)?.keys() ?? []).toHaveLength(0);
  const stamped = imageExport.getPage(0);
  const images = xObjects(imageExport, 0)!;
  const asset = images.lookup(images.keys()[0], PDFRawStream);
  expect(asset.dict.has(PDFName.of('SMask'))).toBeTruthy();
  const graphics = stamped.node.Resources()!.lookup(PDFName.of('ExtGState'), PDFDict);
  expect(graphics.lookup(graphics.keys()[0], PDFDict).lookup(PDFName.of('ca'), PDFNumber).asNumber()).toBeCloseTo(.99);

  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const readable = getDocument({ data: new Uint8Array(outputBytes), useSystemFonts: true });
  try {
    const pageOne = await (await readable.promise).getPage(1);
    const text = (await pageOne.getTextContent()).items.flatMap((item) => 'str' in item ? [item.str] : []);
    expect(text).toContain('Page one');
  } finally {
    await readable.destroy();
  }
  expect(requests).toEqual([]);

  await context.setOffline(false);
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('checkbox', { name: 'Keep documents when reloading' }).click();
  await expect(settings.getByRole('checkbox', { name: 'Keep documents when reloading' })).toBeChecked();
  await settings.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.draft-status')).toHaveText('Local draft saved');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('stamp.png')).toBeVisible();
  await expect(page.getByLabel('Watermark position')).toHaveValue('top-right');
  await page.getByRole('button', { name: 'Remove image' }).click();
  await expect(page.locator('.draft-status')).toHaveText('Local draft saved');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('stamp.png')).toHaveCount(0);
});

test('merges a PDF and an image offline and clears the session', async ({ context, page }) => {
  const response = await page.goto('/', { waitUntil: 'networkidle' });
  expect(response?.headers()['content-security-policy']).toContain("connect-src 'none'");
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 48;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#6633cc';
    context.fillRect(0, 0, 96, 48);
    return canvas.toDataURL().split(',')[1];
  });
  await context.setOffline(true);
  await page.locator('input[type=file]').setInputFiles([
    { name: 'invalid.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a PDF') },
    { name: 'fixture.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() },
    { name: 'scan.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') },
  ]);
  await expect(page.locator('.page-card')).toHaveCount(3);
  const fileName = page.getByRole('textbox', { name: 'File name' });
  await expect(fileName).toHaveValue('fixture');
  await expect(page.locator('.page-card canvas:visible')).toHaveCount(3);
  await page.getByRole('button', { name: 'Preview page 1' }).click();
  await expect(page.getByRole('dialog').locator('canvas:visible')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await page.getByRole('button', { name: 'Rotate page 1' }).click();
  await page.getByRole('button', { name: 'Delete page 2' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Redo' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const artifact = await download;
  expect(artifact.suggestedFilename()).toBe('fixture.pdf');
  const output = await PDFDocument.load(await downloadedBytes(artifact));
  expect(output.getPageCount()).toBe(2);
  expect(output.getPage(0).getWidth()).toBe(202);
  expect(output.getPage(0).getRotation().angle).toBe(90);
  expect(output.getPage(1).getSize()).toEqual({ width: 72, height: 36 });
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);

  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'another.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await expect(page.locator('.page-card')).toHaveCount(4);
  await expect(fileName).toHaveValue('fixture');
  await fileName.fill('My export');
  await page.locator('input[type=file][multiple]').setInputFiles({
    name: 'another-batch.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await expect(page.locator('.page-card')).toHaveCount(6);
  await expect(fileName).toHaveValue('My export');

  await page.getByRole('button', { name: 'Clear session', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear session', exact: true }).click();
  await expect(page.locator('.page-card')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await page.locator('input[type=file]').setInputFiles({
    name: 'offline-again.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await expect(page.locator('.page-card')).toHaveCount(2);
  await expect(fileName).toHaveValue('offline-again');
  await context.setOffline(false);
  await page.reload();
  await expect(page.locator('.page-card')).toHaveCount(0);
  expect(await page.evaluate(async () => ({
    local: localStorage.length, session: sessionStorage.length, databases: await indexedDB.databases(),
  }))).toEqual({ local: 0, session: 0, databases: [] });
});

test('opt-in draft survives reload, is scoped to its tab, and can be removed', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  const toggle = dialog.getByRole('checkbox', { name: 'Keep documents when reloading' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'private-draft.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await expect(page.locator('.page-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Move page 2 earlier' }).click();
  await page.getByRole('button', { name: 'Rotate page 1' }).click();
  await page.getByRole('textbox', { name: 'File name' }).fill('My private export');
  await expect(page.locator('.draft-status')).toHaveText('Local draft saved');

  const storage = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const operation = indexedDB.open('frondpdf-drafts');
      operation.onsuccess = () => resolve(operation.result);
      operation.onerror = () => reject(operation.error);
    });
    try {
      const read = (store: string) => new Promise<{ bytes: ArrayBuffer; iv: Uint8Array }[]>((resolve, reject) => {
        const operation = db.transaction(store).objectStore(store).getAll();
        operation.onsuccess = () => resolve(operation.result);
        operation.onerror = () => reject(operation.error);
      });
      const [draft] = await read('drafts');
      const [file] = await read('files');
      const decoded = new TextDecoder();
      return {
        encryptedState: draft.iv.length === 12 && !decoded.decode(draft.bytes).includes('My private export'),
        encryptedFile: file.iv.length === 12 && !decoded.decode(file.bytes).startsWith('%PDF-'),
      };
    } finally {
      db.close();
    }
  });
  expect(storage).toEqual({ encryptedState: true, encryptedFile: true });

  const childPromise = context.waitForEvent('page');
  await page.evaluate(() => window.open('/', '_blank'));
  const child = await childPromise;
  await expect(child.getByRole('button', { name: 'Choose files' })).toBeEnabled();
  await expect(child.locator('.page-card')).toHaveCount(0);
  await child.close();

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.page-card')).toHaveCount(2);
  await expect(page.getByRole('textbox', { name: 'File name' })).toHaveValue('My private export');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const output = await PDFDocument.load(await downloadedBytes(await pending));
  expect(output.getPage(0).getWidth()).toBe(202);
  expect(output.getPage(0).getRotation().angle).toBe(90);

  await page.getByRole('button', { name: 'Settings' }).click();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('.page-card')).toHaveCount(2);
  expect(await page.evaluate(() => sessionStorage.getItem('frondpdf-draft-key'))).toBeNull();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.draft-status')).toHaveText('Local draft saved');

  await page.getByRole('button', { name: 'Clear session', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear session', exact: true }).click();
  await expect(page.locator('.page-card')).toHaveCount(0);
  const remaining = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const operation = indexedDB.open('frondpdf-drafts');
      operation.onsuccess = () => resolve(operation.result);
      operation.onerror = () => reject(operation.error);
    });
    try {
      const count = (store: string) => new Promise<number>((resolve, reject) => {
        const operation = db.transaction(store).objectStore(store).count();
        operation.onsuccess = () => resolve(operation.result);
        operation.onerror = () => reject(operation.error);
      });
      return { key: sessionStorage.getItem('frondpdf-draft-key'), drafts: await count('drafts'), files: await count('files') };
    } finally {
      db.close();
    }
  });
  expect(remaining).toEqual({ key: null, drafts: 0, files: 0 });
});

test('a fresh tab leaves a closed tab’s draft inaccessible and cleans it up after expiry', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('checkbox').click();
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'closed-tab.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await expect(page.locator('.page-card')).toHaveCount(2);
  await expect(page.locator('.draft-status')).toHaveText('Local draft saved');
  await page.close();

  const fresh = await context.newPage();
  await fresh.goto('/', { waitUntil: 'networkidle' });
  await expect(fresh.getByRole('button', { name: 'Choose files' })).toBeEnabled();
  await expect(fresh.locator('.page-card')).toHaveCount(0);
  const expired = await fresh.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open('frondpdf-drafts');
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    try {
      return await new Promise<boolean>((resolve, reject) => {
        const tx = db.transaction('drafts', 'readwrite');
        const cursor = tx.objectStore('drafts').openCursor();
        let found = false;
        cursor.onsuccess = () => {
          if (!cursor.result) return;
          cursor.result.update({ ...cursor.result.value, expiresAt: Date.now() - 10 });
          found = true;
        };
        tx.oncomplete = () => resolve(found);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
  expect(expired).toBeTruthy();
  await fresh.reload({ waitUntil: 'networkidle' });
  await expect.poll(() => fresh.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open('frondpdf-drafts');
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    try {
      const tx = db.transaction(['drafts', 'files']);
      return await Promise.all(['drafts', 'files'].map((name) => new Promise<number>((resolve, reject) => {
        const count = tx.objectStore(name).count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
      })));
    } finally {
      db.close();
    }
  })).toEqual([0, 0]);
});

test('reorders by drag and exports selected pages and named ZIP groups', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const networkRequests: string[] = [];
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) networkRequests.push(request.url());
  });
  await page.locator('input[type=file]').setInputFiles([
    { name: 'fixture.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() },
    { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') },
  ]);
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('bad.png');
  await expect(page.locator('.page-card')).toHaveCount(2);
  const handle = (await page.getByRole('button', { name: 'Reorder page 2' }).boundingBox())!;
  const firstCard = page.locator('.page-card').first();
  const target = (await firstCard.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await expect(page.locator('.page-drag-overlay img')).toBeVisible();
  await expect(firstCard).toHaveCSS('transition-property', 'transform');
  await expect(firstCard).not.toHaveCSS('transform', 'none');
  await page.mouse.up();
  await expect(page.locator('.page-drag-overlay')).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Select page 1', exact: true }).check();
  await page.getByRole('link', { name: /Split & extract/ }).click();
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const selected = await PDFDocument.load(await downloadedBytes(await download));
  expect(selected.getPageCount()).toBe(1);
  expect(selected.getPage(0).getWidth()).toBe(202);

  await page.getByLabel('Pages to export').selectOption('ranges');
  await page.getByRole('textbox', { name: /^Page ranges/ }).fill('9');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('Use page numbers from 1 to 2');
  await page.getByLabel('Format').selectOption('zip');
  await page.getByLabel('Page groups').fill('1–2; 2');
  await page.getByRole('textbox', { name: 'File name' }).fill('tach-trang');
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download ZIP' }).click();
  const archive = await download;
  expect(archive.suggestedFilename()).toBe('tach-trang.zip');
  const files = unzipSync(await downloadedBytes(archive));
  expect(Object.keys(files)).toEqual(['tach-trang-01.pdf', 'tach-trang-02.pdf']);
  const first = await PDFDocument.load(files['tach-trang-01.pdf']);
  const second = await PDFDocument.load(files['tach-trang-02.pdf']);
  expect(first.getPages().map((entry) => entry.getWidth())).toEqual([202, 201]);
  expect(second.getPages().map((entry) => entry.getWidth())).toEqual([201]);
  expect(networkRequests).toEqual([]);
});

test('reorders by keyboard, supports Escape and Undo, and honors reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/vi/', { waitUntil: 'networkidle' });
  const fixture = await pdfFixture();
  await page.locator('input[type=file]').setInputFiles([
    { name: 'a.pdf', mimeType: 'application/pdf', buffer: fixture },
    { name: 'b.pdf', mimeType: 'application/pdf', buffer: fixture },
  ]);
  const captions = page.locator('.page-grid .page-caption');
  await expect(captions).toHaveText(['a.pdf', 'a.pdf', 'b.pdf', 'b.pdf']);
  const handle = page.getByRole('button', { name: 'Đổi vị trí trang 3' });
  const announcement = page.locator('[role="status"][aria-live="assertive"]');
  await handle.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.page-drag-overlay')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(announcement).toContainText('Vị trí 2 trên 4');
  await expect(page.locator('.page-card').nth(1)).toHaveCSS('transition-duration', '0s');
  await page.keyboard.press('Escape');
  await expect(captions).toHaveText(['a.pdf', 'a.pdf', 'b.pdf', 'b.pdf']);
  await expect(handle).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page.locator('.page-drag-overlay')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(announcement).toContainText('Vị trí 2 trên 4');
  await page.keyboard.press('Enter');
  await expect(captions).toHaveText(['a.pdf', 'b.pdf', 'a.pdf', 'b.pdf']);
  await expect(page.getByRole('button', { name: 'Đổi vị trí trang 2' })).toBeFocused();
  await page.getByRole('button', { name: 'Hoàn tác' }).click();
  await expect(captions).toHaveText(['a.pdf', 'a.pdf', 'b.pdf', 'b.pdf']);
});

test.describe('touch page reordering', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('drags a page across rows and cancels a drop outside the grid', async ({ page, context }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const fixture = await pdfFixture();
    await page.locator('input[type=file]').setInputFiles([
      { name: 'a.pdf', mimeType: 'application/pdf', buffer: fixture },
      { name: 'b.pdf', mimeType: 'application/pdf', buffer: fixture },
    ]);
    const cards = page.locator('.page-card');
    const captions = cards.locator('.page-caption');
    await expect(captions).toHaveText(['a.pdf', 'a.pdf', 'b.pdf', 'b.pdf']);
    await page.locator('.selection-toolbar').evaluate((element) => element.scrollIntoView());
    const touch = await context.newCDPSession(page);
    const handle = page.getByRole('button', { name: 'Reorder page 1' });
    const destination = (await cards.nth(2).boundingBox())!;
    const grid = (await page.locator('.page-grid').boundingBox())!;
    const moveTouch = (x: number, y: number) => touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    const endTouch = () => touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const startTouch = async () => {
      const box = (await handle.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await moveTouch(x, y + 10);
      await expect(page.locator('.page-drag-overlay')).toBeVisible();
    };
    const announcement = page.locator('[role="status"][aria-live="assertive"]');

    await startTouch();
    await moveTouch(destination.x + destination.width / 2, destination.y + destination.height / 2);
    await expect(announcement).toContainText('Position 3 of 4');
    await moveTouch(grid.x - 4, destination.y + destination.height / 2);
    await endTouch();
    await expect(page.locator('.page-drag-overlay')).toHaveCount(0);
    await expect(captions).toHaveText(['a.pdf', 'a.pdf', 'b.pdf', 'b.pdf']);

    await startTouch();
    await moveTouch(destination.x + destination.width / 2, destination.y + destination.height / 2);
    await expect(announcement).toContainText('Position 3 of 4');
    await endTouch();
    await expect(captions).toHaveText(['a.pdf', 'b.pdf', 'a.pdf', 'b.pdf']);
    await touch.detach();
  });
});

test('converts an image to A4 at mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: /Images to PDF/ }).click();
  await expect(page.getByRole('heading', { name: 'Convert images to PDF' })).toBeVisible();
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 90;
    canvas.height = 130;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#245d52';
    context.fillRect(0, 0, 90, 130);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  await page.locator('input[type=file]').setInputFiles({
    name: 'scan.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64'),
  });
  await expect(page.getByLabel('Image page size')).toHaveValue('a4');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const pdf = await PDFDocument.load(await downloadedBytes(await download));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28);
  expect(pdf.getPage(0).getHeight()).toBeCloseTo(841.89);
});

test('sorts images by numeric filename order before export while leaving PDF pages in place', async ({ context, page }) => {
  await page.goto('/vi/', { waitUntil: 'networkidle' });
  await context.setOffline(true);
  const images = await page.evaluate(() => [80, 40, 24].map((width) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 35;
    const drawing = canvas.getContext('2d')!;
    drawing.fillStyle = '#382355';
    drawing.fillRect(0, 0, width, 35);
    return canvas.toDataURL().split(',')[1];
  }));
  const imageFile = (name: string, index: number) => ({
    name, mimeType: 'image/png', buffer: Buffer.from(images[index], 'base64'),
  });
  await page.locator('input[type=file]').setInputFiles([
    imageFile('anh-10.png', 0),
    { name: 'original.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() },
    imageFile('anh-2.png', 1),
    imageFile('anh-1.png', 2),
  ]);
  const captions = page.locator('.page-caption');
  await expect(captions).toHaveText(['anh-10.png', 'original.pdf', 'original.pdf', 'anh-2.png', 'anh-1.png']);
  await page.getByRole('checkbox', { name: 'Chọn trang 1', exact: true }).check();
  const sort = page.getByRole('button', { name: 'Sắp xếp ảnh theo tên A–Z' });
  await sort.click();
  await expect(captions).toHaveText(['anh-1.png', 'original.pdf', 'original.pdf', 'anh-2.png', 'anh-10.png']);
  await expect(page.getByRole('checkbox', { name: 'Chọn trang 5', exact: true })).toBeChecked();
  await sort.click();
  await page.getByRole('button', { name: 'Hoàn tác' }).click();
  await expect(captions).toHaveText(['anh-10.png', 'original.pdf', 'original.pdf', 'anh-2.png', 'anh-1.png']);
  await page.getByRole('button', { name: 'Làm lại' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải PDF' }).click();
  const pdf = await PDFDocument.load(await downloadedBytes(await pending));
  expect(pdf.getPages().map((entry) => entry.getWidth())).toEqual([18, 201, 202, 30, 60]);
});

test('compresses image pages offline while preserving custom layout and source PDF pages', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await context.setOffline(true);
  const files = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1800;
    canvas.height = 2400;
    const ctx = canvas.getContext('2d')!;
    const raster = ctx.createImageData(canvas.width, canvas.height);
    let state = 12345;
    for (let i = 0; i < raster.data.length; i += 4) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const value = 192 + (state >>> 26);
      raster.data.set([value, value, value, 255], i);
    }
    ctx.putImageData(raster, 0, 0);
    const scan = canvas.toDataURL('image/jpeg', .98).split(',')[1];
    canvas.width = 500;
    canvas.height = 600;
    ctx.fillStyle = '#d22828';
    ctx.fillRect(120, 130, 260, 340);
    return { scan, transparent: canvas.toDataURL('image/png').split(',')[1] };
  });
  await page.locator('input[type=file]').setInputFiles([
    { name: 'scan.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(files.scan, 'base64') },
    { name: 'overlay.png', mimeType: 'image/png', buffer: Buffer.from(files.transparent, 'base64') },
    { name: 'original.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() },
  ]);
  await expect(page.locator('.page-card')).toHaveCount(4);

  await page.getByLabel('Image page size').selectOption('custom');
  await page.getByLabel('Width (mm)').fill('100');
  await page.getByLabel('Height (mm)').fill('160');
  await page.getByLabel('Orientation').selectOption('landscape');
  await page.getByLabel('Margins (mm)').fill('50');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('leave space for an image');
  await page.getByLabel('Margins (mm)').fill('10');
  await page.getByLabel('Image placement').selectOption('cover');

  await page.getByRole('button', { name: 'Preview page 1' }).click();
  const canvas = page.getByRole('dialog').locator('canvas:visible');
  await expect(canvas).toHaveCount(1);
  const preview = await canvas.evaluate((element: HTMLCanvasElement) => ({
    aspect: element.width / element.height,
    margin: Array.from(element.getContext('2d')!.getImageData(0, 0, 1, 1).data),
  }));
  expect(preview.aspect).toBeCloseTo(1.6);
  expect(preview.margin).toEqual([255, 255, 255, 255]);
  await page.keyboard.press('Escape');

  async function exportBytes() {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF' }).click();
    return downloadedBytes(await pending);
  }

  const full = await exportBytes();
  await page.getByLabel('Image quality').selectOption('small');
  const compressed = await exportBytes();
  expect(compressed.length).toBeLessThan(full.length * 0.7);
  await expect(page.locator('.feedback').getByText(/Download size:/)).toBeVisible();

  const pdf = await PDFDocument.load(compressed);
  expect(pdf.getPageCount()).toBe(4);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(160 * 72 / 25.4);
  expect(pdf.getPage(0).getHeight()).toBeCloseTo(100 * 72 / 25.4);
  expect(pdf.getPage(2).getSize()).toEqual({ width: 201, height: 320 });
  const xObjects = pdf.getPage(1).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
  const image = xObjects.lookup(xObjects.keys()[0], PDFRawStream);
  expect(image.dict.has(PDFName.of('SMask'))).toBeTruthy();
});

test('compresses scanned PDF images offline while retaining page geometry, selectable text and vectors', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  const rasters = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1500;
    canvas.height = 1800;
    const ctx = canvas.getContext('2d')!;
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    let seed = 12345;
    for (let i = 0; i < pixels.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels.data.set([seed >>> 24, 60 + (seed >>> 26), 125, 255], i);
    }
    ctx.putImageData(pixels, 0, 0);
    return {
      jpeg: canvas.toDataURL('image/jpeg', .98).split(',')[1],
      png: canvas.toDataURL('image/png').split(',')[1],
    };
  });
  const input = await PDFDocument.create();
  const font = await input.embedFont(StandardFonts.Helvetica);
  const jpeg = await input.embedJpg(Buffer.from(rasters.jpeg, 'base64'));
  const png = await input.embedPng(Buffer.from(rasters.png, 'base64'));
  const scan = input.addPage([300, 360]);
  scan.drawImage(jpeg, { x: 0, y: 0, width: 300, height: 360 });
  const mixed = input.addPage([420, 310]);
  mixed.setRotation(degrees(270));
  mixed.setCropBox(10, 20, 400, 270);
  mixed.drawImage(png, { x: 80, y: 60, width: 140, height: 180 });
  mixed.drawRectangle({ x: 30, y: 30, width: 60, height: 30, color: rgb(1, 0, 0) });
  mixed.drawText('Selectable review notes', { x: 35, y: 240, font, size: 18 });
  const inputBytes = Buffer.from(await input.save());

  await page.locator('input[type=file]').setInputFiles({ name: 'mixed-scan.pdf', mimeType: 'application/pdf', buffer: inputBytes });
  await expect(page.locator('.page-card')).toHaveCount(2);
  const panel = page.locator('.compression-panel');
  await panel.getByText('Compress a source PDF', { exact: true }).click();
  await panel.getByLabel('Compression preset').selectOption('small');
  const pending = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Compress and download' }).click();
  const artifact = await pending;
  expect(artifact.suggestedFilename()).toBe('mixed-scan-compressed.pdf');
  const outputBytes = await downloadedBytes(artifact);
  expect(outputBytes.length).toBeLessThan(inputBytes.length * .6);
  await expect(panel.getByRole('status')).toContainText(/Original [\d.]+ MB · Result [\d.]+ (KB|MB)/);
  await expect(panel.getByRole('status')).toContainText('Compressed PDF downloaded.');
  expect(requests).toEqual([]);

  const before = await PDFDocument.load(inputBytes);
  const after = await PDFDocument.load(outputBytes);
  expect(after.getPageCount()).toBe(2);
  for (const index of [0, 1]) {
    const oldPage = before.getPage(index);
    const newPage = after.getPage(index);
    expect(newPage.getMediaBox()).toEqual(oldPage.getMediaBox());
    expect(newPage.getCropBox()).toEqual(oldPage.getCropBox());
    expect(newPage.getRotation()).toEqual(oldPage.getRotation());
    const content = (pdfPage: typeof oldPage) =>
      decodePDFRawStream((pdfPage.node.Contents() as PDFArray).lookup(0, PDFRawStream)).decode();
    expect(content(newPage)).toEqual(content(oldPage));
    const xObjects = newPage.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
    const image = xObjects.lookup(xObjects.keys()[0], PDFRawStream);
    expect(image.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber()).toBe(1400);
    expect(image.dict.lookup(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
  }
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = getDocument({ data: new Uint8Array(outputBytes), useSystemFonts: true });
  const document = await loading.promise;
  const text = await (await document.getPage(2)).getTextContent();
  expect(text.items.map((item) => 'str' in item ? item.str : '').join(' ')).toContain('Selectable review notes');
  await loading.destroy();
});

test('explains when compression produces no downloadable improvement', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const pixelRasters = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(255, 0, 0, 0.5)';
    ctx.fillRect(0, 0, 1, 1);
    const transparent = canvas.toDataURL().split(',')[1];
    ctx.fillStyle = '#f00';
    ctx.fillRect(0, 0, 1, 1);
    return { transparent, opaque: canvas.toDataURL().split(',')[1] };
  });
  async function pdfWithImage(data: string) {
    const pdf = await PDFDocument.create();
    const image = await pdf.embedPng(Buffer.from(data, 'base64'));
    pdf.addPage().drawImage(image);
    return Buffer.from(await pdf.save());
  }
  await page.locator('input[type=file]').setInputFiles([
    { name: 'text.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() },
    { name: 'transparent.pdf', mimeType: 'application/pdf', buffer: await pdfWithImage(pixelRasters.transparent) },
    { name: 'already-small.pdf', mimeType: 'application/pdf', buffer: await pdfWithImage(pixelRasters.opaque) },
  ]);
  await expect(page.locator('.page-card')).toHaveCount(4);
  const panel = page.locator('.compression-panel');
  await panel.getByText('Compress a source PDF', { exact: true }).click();
  const downloads: string[] = [];
  page.on('download', (download) => downloads.push(download.suggestedFilename()));
  const cases = [
    { name: 'text.pdf', message: 'no embedded images' },
    { name: 'transparent.pdf', message: 'unsupported formats' },
    { name: 'already-small.pdf', message: 'did not make this PDF smaller' },
  ];
  for (const { name, message } of cases) {
    await panel.getByLabel('Source PDF').selectOption({ label: name });
    await panel.getByRole('button', { name: 'Compress and download' }).click();
    await expect(panel.getByRole('status')).toContainText(message);
  }
  await page.getByRole('link', { name: 'Tiếng Việt' }).click();
  await expect(panel.getByLabel('Mức nén')).toHaveValue('balanced');
  await expect(panel.getByRole('status')).toContainText('Bản gốc');
  expect(downloads).toEqual([]);
});

test('switches languages offline without losing work or leaving stale messages', async ({ context, page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await context.setOffline(true);
  await page.locator('input[type=file]').setInputFiles([
    { name: 'fixture.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() },
    { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') },
  ]);
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('Choose a PDF, JPG, PNG, WebP, or AVIF file.');
  await expect(page.locator('.page-card')).toHaveCount(2);

  await page.getByRole('link', { name: 'Tiếng Việt' }).click();
  await expect(page).toHaveURL(/\/vi\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'vi');
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://frondpdf.vercel.app/vi/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gộp, tách và sắp xếp PDF');
  await expect(page.locator('.workspace').getByRole('alert')).toContainText('Chọn tệp PDF, JPG, PNG, WebP hoặc AVIF.');
  await expect(page.locator('.page-card')).toHaveCount(2);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải PDF' }).click();
  expect((await PDFDocument.load(await downloadedBytes(await download))).getPageCount()).toBe(2);

  await page.goBack();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.page-card')).toHaveCount(2);
  await expect(page.locator('.feedback').getByText(/Your file is ready\./)).toBeVisible();
});

test('opens tool routes offline and keeps the image and PDF workspaces independent', async ({ context, page }) => {
  await page.goto('/organize-pdf/', { waitUntil: 'networkidle' });
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  const pdf = { name: 'document.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() };
  const input = page.locator('input[type=file][multiple]');
  const cards = page.locator('.page-card');
  await expect(input).toHaveAttribute('accept', /application\/pdf/);
  await input.setInputFiles(pdf);
  await expect(cards).toHaveCount(2);

  await page.getByRole('link', { name: /^Images to PDF/ }).click();
  await expect(page).toHaveURL(/\/images-to-pdf\/$/);
  await expect(cards).toHaveCount(0);
  await expect(input).not.toHaveAttribute('accept', /application\/pdf/);
  await input.setInputFiles(pdf);
  await expect(page.locator('.feedback[role="alert"]')).toContainText('Choose a JPG, PNG, WebP, or AVIF image.');
  await input.setInputFiles({
    name: 'transparent.webp', mimeType: 'image/webp',
    buffer: await readFile(new URL('./fixtures/conversions/transparent.webp', import.meta.url)),
  });
  await expect(cards).toHaveCount(1);
  await expect(page.locator('.feedback[role="alert"]')).toHaveCount(0);
  await expect(page.getByLabel('File name')).toHaveValue('transparent');

  await page.getByRole('link', { name: 'Tiếng Việt' }).click();
  await expect(page).toHaveURL(/\/vi\/images-to-pdf\/$/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://frondpdf.vercel.app/vi/images-to-pdf/');
  await expect(cards).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/images-to-pdf\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.goBack();
  await expect(page).toHaveURL(/\/organize-pdf\/$/);
  await expect(cards).toHaveCount(2);
  await expect(page.getByLabel('File name')).toHaveValue('document');
  await page.getByRole('link', { name: /^PDF to text/ }).click();
  await expect(page).toHaveURL(/\/pdf-to-text\/$/);
  await expect(page.getByLabel('Format')).toHaveValue('txt');
  await expect(cards).toHaveCount(2);
  expect(requests).toEqual([]);
});

test('ships localized HTML and discovery files for every tool route', async ({ request }) => {
  const routes = [
    ['/', 'Merge, split, and organize PDFs', 'Gộp, tách và sắp xếp PDF'],
    ['/split-pdf/', 'Split &amp; extract PDF pages', 'Tách và trích trang PDF'],
    ['/images-to-pdf/', 'Convert images to PDF', 'Chuyển ảnh thành PDF'],
    ['/pdf-to-text/', 'Convert PDF to TXT or Markdown', 'Chuyển PDF thành TXT hoặc Markdown'],
    ['/pdf-to-images/', 'Convert PDF pages to images', 'Chuyển trang PDF thành ảnh'],
  ];
  for (const [path, language, heading] of routes.flatMap(([route, en, vi]) => [
    [route, 'en', en], [`/vi${route}`, 'vi', vi],
  ])) {
    const response = await request.get(path);
    expect(response.ok()).toBeTruthy();
    const html = await response.text();
    expect(html).toContain(`<html lang="${language}">`);
    expect(html).toContain(`<h1 id="workspace-title">${heading}</h1>`);
    expect(html).toContain(`rel="canonical" href="https://frondpdf.vercel.app${path}"`);
    const enPath = language === 'vi' ? path.slice(3) : path;
    expect(html).toMatch(new RegExp(`href[Ll]ang="en" href="https://frondpdf.vercel.app${enPath}"`));
    expect(html).toMatch(new RegExp(`href[Ll]ang="vi" href="https://frondpdf.vercel.app/vi${enPath}"`));
    expect(html).toMatch(new RegExp(`href[Ll]ang="x-default" href="https://frondpdf.vercel.app${enPath}"`));
    expect(html).toContain('"@type":"WebApplication"');
    expect(html).toContain('https://frondpdf.vercel.app/social-card.png');
    expect(html).toContain(`href="${language === 'vi' ? '/vi' : ''}/images-to-pdf/"`);
  }
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://frondpdf.vercel.app/sitemap.xml');
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const [route] of routes) {
    expect(sitemap).toContain(`<loc>https://frondpdf.vercel.app${route}</loc>`);
    expect(sitemap).toContain(`<loc>https://frondpdf.vercel.app/vi${route}</loc>`);
  }
  const notFound = await request.get('/unknown-tool/');
  expect(notFound.status()).toBe(404);
  const notFoundHtml = await notFound.text();
  expect(notFoundHtml).toContain('Page not found');
  expect(notFoundHtml).toContain('href="/"');
  expect(notFoundHtml).not.toMatch(/<style\b|style="/i);
  expect((await request.get('/pdf-asset-licenses.txt')).ok()).toBeTruthy();
  expect((await request.get('/third-party-licenses.md')).ok()).toBeTruthy();
  expect((await request.get('/social-card.png')).headers()['content-type']).toContain('image/png');
});
