export const MAX_DOCUMENT_BYTES = 3 * 1024 * 1024;

export interface ExtractedDocument {
  text: string;
  fileName: string;
  format: "text" | "pdf" | "docx";
  originalCharacters: number;
  truncated: boolean;
  pages?: number;
}
