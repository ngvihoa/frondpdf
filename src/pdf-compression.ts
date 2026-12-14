import { unzlibSync } from 'fflate';
import { JpegEmbedder, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import { WorkspaceError } from './workspace-error';
import { compressionPresets, type CompressionPreset, type CompressionResult } from './compression-options';

const name = PDFName.of;
const plainImageKeys = new Set([
  'Type', 'Subtype', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent',
  'Filter', 'Length', 'Interpolate', 'Metadata', 'StructParent', 'OC',
].map(name));

function nameValue(dict: PDFDict, key: string) {
  return dict.lookup(name(key));
}

function dimensions(dict: PDFDict) {
  const width = dict.lookupMaybe(name('Width'), PDFNumber)?.asNumber() ?? 0;
  const height = dict.lookupMaybe(name('Height'), PDFNumber)?.asNumber() ?? 0;
  return { width, height };
}

async function replaceImage(image: PDFRawStream, preset: typeof compressionPresets[CompressionPreset]) {
  const { dict } = image;
  if (!dict.keys().every((key) => plainImageKeys.has(key))) return;
  const space = nameValue(dict, 'ColorSpace');
  if (space !== name('DeviceRGB') && space !== name('DeviceGray')) return;
  if (dict.lookupMaybe(name('BitsPerComponent'), PDFNumber)?.asNumber() !== 8) return;
  const filter = nameValue(dict, 'Filter');
  if (filter !== name('DCTDecode') && filter !== name('FlateDecode')) return;
  const { width, height } = dimensions(dict);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
    || width * height > 16_000_000 || Math.max(width, height) > 8192) return;

  let bitmap: ImageBitmap;
  if (filter === name('DCTDecode')) {
    const bytes = new Uint8Array(image.contents);
    const jpeg = await JpegEmbedder.for(bytes);
    if (jpeg.width !== width || jpeg.height !== height || jpeg.bitsPerComponent !== 8 || name(jpeg.colorSpace) !== space) return;
    bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), {
      imageOrientation: 'none', colorSpaceConversion: 'none',
    });
  } else {
    const components = space === name('DeviceRGB') ? 3 : 1;
    const expected = width * height * components;
    const pixels = unzlibSync(image.contents, { out: new Uint8Array(expected + 1) });
    if (pixels.length !== expected) return;
    const rgba = new ImageData(width, height);
    for (let pixel = 0, channel = 0; pixel < rgba.data.length; pixel += 4, channel += components) {
      rgba.data[pixel] = pixels[channel];
      rgba.data[pixel + 1] = pixels[channel + (components === 3 ? 1 : 0)];
      rgba.data[pixel + 2] = pixels[channel + (components === 3 ? 2 : 0)];
      rgba.data[pixel + 3] = 255;
    }
    bitmap = await createImageBitmap(rgba);
  }
  try {
    if (bitmap.width !== width || bitmap.height !== height) return;
    const scale = Math.min(1, preset.edge / Math.max(width, height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new WorkspaceError('imageCanvas');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: preset.jpeg });
    if (jpeg.type !== 'image/jpeg') throw new WorkspaceError('imageEncoding');
    if (jpeg.size >= image.contents.length) return { smaller: false } as const;

    const bytes = new Uint8Array(await jpeg.arrayBuffer());
    const encoded = await JpegEmbedder.for(bytes);
    const replacement = dict.clone();
    replacement.set(name('Filter'), name('DCTDecode'));
    replacement.set(name('ColorSpace'), name(encoded.colorSpace));
    replacement.set(name('Width'), PDFNumber.of(encoded.width));
    replacement.set(name('Height'), PDFNumber.of(encoded.height));
    return { smaller: true, image: PDFRawStream.of(replacement, bytes) } as const;
  } finally {
    bitmap.close();
  }
}

export async function compressPdf(
  source: File, preset: CompressionPreset, progress: (completed: number, total: number) => void,
): Promise<{ blob: Blob; compression: CompressionResult }> {
  const pdf = await PDFDocument.load(await source.arrayBuffer(), { updateMetadata: false });
  const objects = pdf.context.enumerateIndirectObjects();
  const masks = new Set<PDFRef>();
  const images: [PDFRef, PDFRawStream][] = [];
  for (const [ref, object] of objects) {
    if (object instanceof PDFDict && (object.has(name('ByteRange'))
      || nameValue(object, 'Type') === name('Sig') || nameValue(object, 'FT') === name('Sig'))) {
      throw new WorkspaceError('compressionSignature');
    }
    if (object instanceof PDFRawStream && nameValue(object.dict, 'Subtype') === name('Image')) {
      images.push([ref, object]);
      for (const key of ['Mask', 'SMask']) {
        const mask = object.dict.get(name(key));
        if (mask instanceof PDFRef) masks.add(mask);
      }
    }
  }

  const original = (status: CompressionResult['status'], outputBytes = source.size) => ({
    blob: source, compression: { inputBytes: source.size, outputBytes, status },
  });
  if (!images.length) return original('noImages');
  let supported = 0;
  let changed = false;
  for (const [index, [ref, image]] of images.entries()) {
    if (!masks.has(ref)) {
      // Bad or unsupported image streams can remain in the original form.
      const replacement = await replaceImage(image, compressionPresets[preset]).catch((error) => {
        if (error instanceof WorkspaceError) throw error;
        return undefined;
      });
      if (replacement) supported++;
      if (replacement?.smaller) {
        pdf.context.assign(ref, replacement.image);
        changed = true;
      }
    }
    progress(index + 1, images.length);
  }
  if (!supported) return original('unsupported');
  if (!changed) return original('notSmaller');
  const output = await pdf.save({ addDefaultPage: false, updateFieldAppearances: false });
  if (output.length >= source.size) return original('notSmaller', output.length);
  return {
    blob: new Blob([new Uint8Array(output)], { type: 'application/pdf' }),
    compression: { inputBytes: source.size, outputBytes: output.length, status: 'smaller' },
  };
}
