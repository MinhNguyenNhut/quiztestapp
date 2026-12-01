import {
  getDocument,
  GlobalWorkerOptions,
  type PDFPageProxy,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import type { AiQuizSourceImageRegion } from '../api/aiQuizApi';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type DocumentTextErrorCode =
  | 'unsupported'
  | 'fileTooLarge'
  | 'tooManyPdfPages'
  | 'pageTextTooLong'
  | 'sourceTooLong'
  | 'imageProcessingFailed'
  | 'pageImageTooLarge'
  | 'noText'
  | 'readFailed';

export interface PdfSourceImage {
  pageNumber: number;
  data: string;
}

export interface PdfSourcePage {
  pageNumber: number;
  text: string;
  imageData?: string;
}

export interface ExtractedDocumentMaterial {
  text: string;
  sourcePages: Array<Pick<PdfSourcePage, 'pageNumber' | 'text'>>;
}

export class DocumentTextError extends Error {
  readonly code: DocumentTextErrorCode;

  constructor(code: DocumentTextErrorCode) {
    super(code);
    this.code = code;
    this.name = 'DocumentTextError';
  }
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PDF_FILE_BYTES = 50 * 1024 * 1024;
const MAX_SOURCE_LENGTH = 12_000;
const MAX_PDF_PAGES = 200;
const MAX_PAGE_TEXT_LENGTH = 50_000;
const MAX_IMAGE_DATA_LENGTH = 150_000;
const MAX_CROP_DIMENSION = 1200;

async function renderPdfPage(
  page: PDFPageProxy,
  pageNumber: number,
): Promise<PdfSourceImage> {
  const baseViewport = page.getViewport({ scale: 1 });
  let scale = Math.min(
    1.5,
    1500 / Math.max(baseViewport.width, baseViewport.height),
  );

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    try {
      const context = canvas.getContext('2d');
      if (!context) throw new DocumentTextError('imageProcessingFailed');
      await page.render({ canvasContext: context, viewport }).promise;
      const imageData = canvas.toDataURL('image/jpeg', 0.72 - attempt * 0.08);
      if (!imageData.startsWith('data:image/jpeg;base64,')) {
        throw new DocumentTextError('imageProcessingFailed');
      }
      const data = imageData.slice(imageData.indexOf(',') + 1);
      if (data.length <= MAX_IMAGE_DATA_LENGTH) {
        return { pageNumber, data };
      }
    } catch (error) {
      if (error instanceof DocumentTextError) throw error;
      throw new DocumentTextError('imageProcessingFailed');
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
    scale *= 0.75;
  }

  throw new DocumentTextError('pageImageTooLarge');
}

export async function renderPdfSourcePages(
  file: File,
  pages: Array<Pick<PdfSourcePage, 'pageNumber' | 'text'>>,
  onProgress?: (current: number, total: number) => void,
): Promise<PdfSourcePage[]> {
  const loadingTask = getDocument({ data: await file.arrayBuffer() });
  const pdf = await loadingTask.promise;

  try {
    const sourcePages: PdfSourcePage[] = [];
    for (const [index, pageText] of pages.entries()) {
      const page = await pdf.getPage(pageText.pageNumber);
      let imageData: string;
      try {
        imageData = (await renderPdfPage(page, pageText.pageNumber)).data;
      } finally {
        page.cleanup();
      }
      sourcePages.push({ ...pageText, imageData });
      onProgress?.(index + 1, pages.length);
    }
    return sourcePages;
  } finally {
    await pdf.destroy();
  }
}

export interface PdfImageCropRequest {
  key: string;
  pageNumber: number;
  region: AiQuizSourceImageRegion;
  relatedText: string[];
}

interface PdfTextRegion {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export async function cropPdfPageRegions(
  file: File,
  requests: PdfImageCropRequest[],
  onProgress?: (current: number, total: number) => void,
): Promise<Map<string, string>> {
  const requestsByPage = new Map<number, PdfImageCropRequest[]>();
  for (const request of requests) {
    const pageRequests = requestsByPage.get(request.pageNumber) ?? [];
    pageRequests.push(request);
    requestsByPage.set(request.pageNumber, pageRequests);
  }

  const crops = new Map<string, string>();
  if (requestsByPage.size === 0) return crops;

  const loadingTask = getDocument({ data: await file.arrayBuffer() });
  const pdf = await loadingTask.promise;
  try {
    const pages = [...requestsByPage.entries()];
    for (const [pageIndex, [pageNumber, pageRequests]] of pages.entries()) {
      const page = await pdf.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(
        1.5,
        1800 / Math.max(baseViewport.width, baseViewport.height),
      );
      const viewport = page.getViewport({ scale });
      const textRegions = await getPdfTextRegions(page, viewport, scale);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = Math.ceil(viewport.width);
      pageCanvas.height = Math.ceil(viewport.height);
      try {
        const context = pageCanvas.getContext('2d');
        if (!context) throw new DocumentTextError('imageProcessingFailed');
        await page.render({ canvasContext: context, viewport }).promise;

        for (const { key, region, relatedText } of pageRequests) {
          const x = Math.max(0, Math.min(1, region.x));
          const y = Math.max(0, Math.min(1, region.y));
          const right = Math.max(x, Math.min(1, region.x + region.width));
          const bottom = Math.max(y, Math.min(1, region.y + region.height));
          const core = {
            left: x * pageCanvas.width,
            top: y * pageCanvas.height,
            right: right * pageCanvas.width,
            bottom: bottom * pageCanvas.height,
          };
          const paddingX = Math.max(2, (core.right - core.left) * 0.05);
          const paddingY = Math.max(2, (core.bottom - core.top) * 0.05);
          const crop = {
            left: Math.max(0, core.left - paddingX),
            top: Math.max(0, core.top - paddingY),
            right: Math.min(pageCanvas.width, core.right + paddingX),
            bottom: Math.min(pageCanvas.height, core.bottom + paddingY),
          };
          for (const textRegion of textRegions) {
            if (!isRelatedQuestionText(textRegion.text, relatedText)) continue;
            const overlapsVerticalCore =
              textRegion.top < core.bottom && textRegion.bottom > core.top;
            const overlapsHorizontalCore =
              textRegion.left < core.right && textRegion.right > core.left;
            if (
              overlapsVerticalCore &&
              textRegion.right <= core.left &&
              textRegion.right >= crop.left
            ) {
              crop.left = Math.max(
                crop.left,
                Math.min(core.left, textRegion.right + 2),
              );
            }
            if (
              overlapsVerticalCore &&
              textRegion.left >= core.right &&
              textRegion.left <= crop.right
            ) {
              crop.right = Math.min(
                crop.right,
                Math.max(core.right, textRegion.left - 2),
              );
            }
            if (
              overlapsHorizontalCore &&
              textRegion.bottom <= core.top &&
              textRegion.bottom >= crop.top
            ) {
              crop.top = Math.max(
                crop.top,
                Math.min(core.top, textRegion.bottom + 2),
              );
            }
            if (
              overlapsHorizontalCore &&
              textRegion.top >= core.bottom &&
              textRegion.top <= crop.bottom
            ) {
              crop.bottom = Math.min(
                crop.bottom,
                Math.max(core.bottom, textRegion.top - 2),
              );
            }
          }
          const sourceX = Math.floor(Math.max(0, crop.left));
          const sourceY = Math.floor(Math.max(0, crop.top));
          const sourceRight = Math.ceil(Math.min(pageCanvas.width, crop.right));
          const sourceBottom = Math.ceil(Math.min(pageCanvas.height, crop.bottom));
          const sourceWidth = sourceRight - sourceX;
          const sourceHeight = sourceBottom - sourceY;
          if (sourceWidth < 1 || sourceHeight < 1) {
            throw new DocumentTextError('imageProcessingFailed');
          }

          const outputScale = Math.min(
            1,
            MAX_CROP_DIMENSION / Math.max(sourceWidth, sourceHeight),
          );
          const cropCanvas = document.createElement('canvas');
          cropCanvas.width = Math.max(1, Math.ceil(sourceWidth * outputScale));
          cropCanvas.height = Math.max(1, Math.ceil(sourceHeight * outputScale));
          try {
            const cropContext = cropCanvas.getContext('2d');
            if (!cropContext) throw new DocumentTextError('imageProcessingFailed');
            cropContext.drawImage(
              pageCanvas,
              sourceX,
              sourceY,
              sourceWidth,
              sourceHeight,
              0,
              0,
              cropCanvas.width,
              cropCanvas.height,
            );
            const data = cropCanvas.toDataURL('image/jpeg', 0.82);
            if (!data.startsWith('data:image/jpeg;base64,')) {
              throw new DocumentTextError('imageProcessingFailed');
            }
            crops.set(key, data);
          } finally {
            cropCanvas.width = 0;
            cropCanvas.height = 0;
          }
        }
      } catch (error) {
        if (error instanceof DocumentTextError) throw error;
        throw new DocumentTextError('imageProcessingFailed');
      } finally {
        pageCanvas.width = 0;
        pageCanvas.height = 0;
        page.cleanup();
      }
      onProgress?.(pageIndex + 1, pages.length);
    }
    return crops;
  } finally {
    await pdf.destroy();
  }
}

async function getPdfTextRegions(
  page: PDFPageProxy,
  viewport: ReturnType<PDFPageProxy['getViewport']>,
  scale: number,
): Promise<PdfTextRegion[]> {
  const content = await page.getTextContent();
  const regions: PdfTextRegion[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim() || !('transform' in item)) continue;
    const [baselineX, baselineY] = viewport.convertToViewportPoint(
      item.transform[4],
      item.transform[5],
    );
    const width = Math.abs(item.width * scale);
    const height = Math.abs(item.height * scale);
    if (![baselineX, baselineY, width, height].every(Number.isFinite)) continue;
    regions.push({
      text: item.str,
      left: baselineX,
      top: baselineY - height,
      right: baselineX + width,
      bottom: baselineY,
    });
  }
  return regions;
}

function isRelatedQuestionText(text: string, relatedText: string[]): boolean {
  const normalizedItem = normalizePdfText(text);
  if (!normalizedItem) return false;
  if (
    /^(?:cau|question)\s*\d+$/.test(normalizedItem) ||
    /^(?:dap an|loi giai|huong dan|answer|solution)$/.test(normalizedItem)
  ) {
    return true;
  }
  if (normalizedItem.length < 8) return false;
  return relatedText.some((source) =>
    normalizePdfText(source).includes(normalizedItem),
  );
}

function normalizePdfText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

async function extractPdfMaterial(file: File): Promise<ExtractedDocumentMaterial> {
  const loadingTask = getDocument({ data: await file.arrayBuffer() });
  const pdf = await loadingTask.promise;

  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new DocumentTextError('tooManyPdfPages');
    }

    const sourcePages: Array<Pick<PdfSourcePage, 'pageNumber' | 'text'>> = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        const pageText = content.items
          .filter((item) => 'str' in item)
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ');
        if (pageText.length > MAX_PAGE_TEXT_LENGTH) {
          throw new DocumentTextError('pageTextTooLong');
        }
        sourcePages.push({ pageNumber, text: pageText });
      } finally {
        page.cleanup();
      }
    }

    const text = sourcePages
      .map(({ text: pageText }) => pageText)
      .join('\n')
      .slice(0, MAX_SOURCE_LENGTH);
    return { text, sourcePages };
  } finally {
    await pdf.destroy();
  }
}

export async function extractDocumentMaterial(
  file: File,
): Promise<ExtractedDocumentMaterial> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const maxFileSize = extension === 'pdf' ? MAX_PDF_FILE_BYTES : MAX_FILE_BYTES;
  if (file.size > maxFileSize) {
    throw new DocumentTextError('fileTooLarge');
  }

  let material: ExtractedDocumentMaterial;

  try {
    if (extension === 'txt') {
      material = { text: await file.text(), sourcePages: [] };
    } else if (extension === 'docx') {
      const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      material = { text: result.value, sourcePages: [] };
    } else if (extension === 'pdf') {
      material = await extractPdfMaterial(file);
    } else {
      throw new DocumentTextError('unsupported');
    }
  } catch (error) {
    if (error instanceof DocumentTextError) throw error;
    throw new DocumentTextError('readFailed');
  }

  if (
    !material.text.trim() &&
    material.sourcePages.length === 0
  ) {
    throw new DocumentTextError('noText');
  }
  if (extension !== 'pdf' && material.text.length > MAX_SOURCE_LENGTH) {
    throw new DocumentTextError('sourceTooLong');
  }

  return material;
}
