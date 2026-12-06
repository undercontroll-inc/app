import { apiClient, getErrorMessage } from "../providers/api";
import { postJson, requestAndUpload } from "./directUpload";
import { createFilePart, guessMimeType } from "./uploadFile";

const UPLOAD_TIMEOUT_MS = 60000;

const ERROR_MESSAGES = {
  STOCK_IMPORT_UNAVAILABLE: "A leitura automática está indisponível agora. Envie o XML da nota ou tente mais tarde.",
  STOCK_IMPORT_NOT_FOUND: "Essa importação não existe mais.",
  STOCK_IMPORT_INVALID_STATE: "Essa importação já foi concluída ou cancelada.",
  COMPONENT_NOT_FOUND: "Um dos produtos escolhidos não existe mais no estoque. Revise as associações.",
};

const INVALID_FILE_MESSAGES = [
  [/10\s?MB|too large|size/i, "O arquivo passa de 10 MB. Tire uma foto com menos resolução."],
  [/pages?/i, "O PDF tem páginas demais. Envie no máximo 5 páginas."],
  [/type|mime|unsupported|match|heic/i, "Formato não suportado. Envie foto, PDF ou XML da nota."],
  [/empty|required/i, "O arquivo está vazio. Tente novamente."],
];

export function stockImportErrorMessage(error) {
  if (error?.code && ERROR_MESSAGES[error.code]) return ERROR_MESSAGES[error.code];
  const message = error?.message || getErrorMessage(error);
  if (error?.code === "STOCK_IMPORT_INVALID" || error?.code === "UPLOAD_INVALID") {
    const match = INVALID_FILE_MESSAGES.find(([pattern]) => pattern.test(message));
    return match ? match[1] : "Não foi possível enviar esse arquivo. Tente outro.";
  }
  return message || "Algo deu errado. Tente novamente.";
}

export { createFilePart, guessMimeType };

class StockImportService {
  async upload({ uri, name, mimeType }) {
    const uploadId = await requestAndUpload("/stock-imports/uploads", {
      uri,
      name,
      mimeType,
      fields: { fileName: name || null },
      timeoutMs: UPLOAD_TIMEOUT_MS,
    });
    return postJson("/stock-imports", { uploadId });
  }

  async get(importId, { signal } = {}) {
    const response = await apiClient.get(`/stock-imports/${importId}`, { signal });
    return response.data;
  }

  async list({ status, limit = 20, signal } = {}) {
    const response = await apiClient.get("/stock-imports", {
      signal,
      params: { ...(status ? { status } : {}), limit },
    });
    return response.data ?? [];
  }

  async saveDraft(importId, payload) {
    const response = await apiClient.put(`/stock-imports/${importId}`, payload);
    return response.data;
  }

  async confirm(importId, payload) {
    const response = await apiClient.post(`/stock-imports/${importId}/confirm`, payload);
    return response.data;
  }

  async retry(importId) {
    const response = await apiClient.post(`/stock-imports/${importId}/retry`);
    return response.data;
  }

  async cancel(importId) {
    await apiClient.delete(`/stock-imports/${importId}`);
  }
}

export const stockImportService = new StockImportService();
