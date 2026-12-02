import { AnnotationMode } from 'pdfjs-dist';

/** Match printable annotations, forms and optional layers throughout the workspace. */
export function printAppearance(pdf) {
  return {
    intent: 'print',
    annotationMode: AnnotationMode.ENABLE_STORAGE,
    printAnnotationStorage: pdf.annotationStorage.print,
    optionalContentConfigPromise: pdf.getOptionalContentConfig({ intent: 'print' }),
    background: '#fff',
  };
}
