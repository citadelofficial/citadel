import * as Print from 'expo-print';
import * as FileSystemLegacy from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { buildNoteDocumentHtml, type BuildNoteHtmlOptions } from './noteHtml';

export interface ExportNotePdfOptions extends Omit<BuildNoteHtmlOptions, 'forPrint' | 'isDark'> {
  mode?: 'download' | 'share';
}

export interface ExportNotePdfResult {
  ok: boolean;
  uri?: string;
  error?: string;
}

function toSafePdfFilename(rawTitle: string): string {
  const cleaned = rawTitle
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return cleaned || 'Citadel_Note';
}

/**
 * Generates an offline PDF using expo-print from the shared Note HTML builder
 * and presents it via the native share/save sheet.
 */
export async function exportNoteAsPdf({
  title = 'Citadel Note',
  author,
  date,
  sectionTitle,
  content,
  accentColor,
  mode = 'share',
}: ExportNotePdfOptions): Promise<ExportNotePdfResult> {
  try {
    const html = buildNoteDocumentHtml({
      title,
      author,
      date,
      sectionTitle,
      content,
      accentColor,
      isDark: false,
      forPrint: true,
    });

    const { uri: tempUri } = await Print.printToFileAsync({ html });
    let finalUri = tempUri;

    const baseDir = FileSystemLegacy.documentDirectory || FileSystemLegacy.cacheDirectory;
    if (baseDir) {
      const targetUri = `${baseDir}${toSafePdfFilename(title)}.pdf`;
      try {
        await FileSystemLegacy.deleteAsync(targetUri, { idempotent: true }).catch(() => {});
        await FileSystemLegacy.moveAsync({ from: tempUri, to: targetUri });
        finalUri = targetUri;
      } catch {
        finalUri = tempUri;
      }
    }

    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      return { ok: false, uri: finalUri, error: 'Sharing not available on this device.' };
    }

    await Sharing.shareAsync(finalUri, {
      mimeType: 'application/pdf',
      UTI: 'com.adobe.pdf',
      dialogTitle: mode === 'download' ? `Save ${title}` : `Share ${title}`,
    });

    return { ok: true, uri: finalUri };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || (mode === 'download' ? 'Could not download note.' : 'Could not share note.'),
    };
  }
}
