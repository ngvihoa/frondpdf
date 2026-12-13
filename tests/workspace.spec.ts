import { expect, test, type Download } from '@playwright/test';
import { unzipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';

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
    { name: 'fixture.pdf', mimeType: 'application/pdf', buffer: await pdfFixture() },
    { name: 'scan.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') },
  ]);
  await expect(page.locator('.page-card')).toHaveCount(3);
  await expect(page.locator('.page-card canvas:visible')).toHaveCount(3);
  await page.getByRole('button', { name: 'Xem trước trang 1' }).click();
  await expect(page.getByRole('dialog').locator('canvas:visible')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Đưa trang 2 về trước' }).click();
  await page.getByRole('button', { name: 'Xoay trang 1' }).click();
  await page.getByRole('button', { name: 'Xóa trang 2' }).click();
  await page.getByRole('button', { name: 'Hoàn tác' }).click();
  await page.getByRole('button', { name: 'Làm lại' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải PDF' }).click();
  const artifact = await download;
  expect(artifact.suggestedFilename()).toBe('tai-lieu.pdf');
  const output = await PDFDocument.load(await downloadedBytes(artifact));
  expect(output.getPageCount()).toBe(2);
  expect(output.getPage(0).getWidth()).toBe(202);
  expect(output.getPage(0).getRotation().angle).toBe(90);
  expect(output.getPage(1).getSize()).toEqual({ width: 72, height: 36 });
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);

  await page.getByRole('button', { name: 'Xóa phiên', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xóa phiên', exact: true }).click();
  await expect(page.locator('.page-card')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Hoàn tác' })).toBeDisabled();
  await page.locator('input[type=file]').setInputFiles({
    name: 'offline-again.pdf', mimeType: 'application/pdf', buffer: await pdfFixture(),
  });
  await expect(page.locator('.page-card')).toHaveCount(2);
  await context.setOffline(false);
  await page.reload();
  await expect(page.locator('.page-card')).toHaveCount(0);
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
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
  await expect(page.getByRole('alert')).toContainText('bad.png');
  await expect(page.locator('.page-card')).toHaveCount(2);
  await page.locator('.drag-handle').nth(1).dragTo(page.locator('.page-card').nth(0));
  await page.getByRole('checkbox', { name: 'Chọn trang 1', exact: true }).check();
  await page.getByRole('button', { name: /Tách & trích trang/ }).click();
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải PDF' }).click();
  const selected = await PDFDocument.load(await downloadedBytes(await download));
  expect(selected.getPageCount()).toBe(1);
  expect(selected.getPage(0).getWidth()).toBe(202);

  await page.getByLabel('Trang xuất').selectOption('ranges');
  await page.getByRole('textbox', { name: /^Khoảng trang/ }).fill('9');
  await page.getByRole('button', { name: 'Tải PDF' }).click();
  await expect(page.getByRole('alert')).toContainText('Chọn các trang từ 1 đến 2');
  await page.getByLabel('Định dạng').selectOption('zip');
  await page.getByLabel('Nhóm trang').fill('1–2; 2');
  await page.getByRole('textbox', { name: 'Tên tệp' }).fill('tach-trang');
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải ZIP' }).click();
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

test('converts an image to A4 at mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: /Ảnh thành PDF/ }).click();
  await expect(page.getByRole('heading', { name: 'Ảnh thành PDF' })).toBeVisible();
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
  await expect(page.getByLabel('Khổ trang ảnh')).toHaveValue('a4');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải PDF' }).click();
  const pdf = await PDFDocument.load(await downloadedBytes(await download));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getPage(0).getWidth()).toBeCloseTo(595.28);
  expect(pdf.getPage(0).getHeight()).toBeCloseTo(841.89);
});
