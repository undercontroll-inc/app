import { File } from "expo-file-system";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const EXTENSION_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
  xml: "application/xml",
};

export function guessMimeType(name, fallback) {
  if (fallback) return fallback;
  const extension = String(name ?? "")
    .split(".")
    .pop()
    ?.toLowerCase();
  return EXTENSION_TYPES[extension] ?? "application/octet-stream";
}

export function createFilePart(file, { name, mimeType }) {
  return {
    name: name || "arquivo",
    type: guessMimeType(name, mimeType),
    bytes: () => file.bytes(),
  };
}

export function openUploadFile(uri, maxBytes = MAX_UPLOAD_BYTES) {
  const file = new File(uri);
  if (!file.exists) throw new Error("Não foi possível ler o arquivo selecionado.");
  if ((file.size ?? 0) <= 0) throw new Error("O arquivo está vazio. Tente novamente.");
  if (file.size > maxBytes) throw new Error("O arquivo passa de 10 MB. Tire uma foto com menos resolução.");
  return file;
}
