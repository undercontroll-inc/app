import { fetch as expoFetch } from "expo/fetch";
import { ApiError, apiClient, isAbortError, normalizeError } from "../providers/api";
import { guessMimeType, openUploadFile } from "./uploadFile";

const UNSIGNABLE_HEADERS = new Set(["content-length", "host"]);

const STORAGE_REJECTED_MESSAGE = "O envio do arquivo foi recusado. Tente de novo.";

function sendableHeaders(headers = {}) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !UNSIGNABLE_HEADERS.has(name.toLowerCase())));
}

export async function requestAndUpload(
  requestPath,
  {
    uri,
    name,
    mimeType,
    fields = {},
    timeoutMs = 60000,
    timeoutMessage = "O envio demorou demais. Verifique sua conexão e tente de novo.",
  },
) {
  const file = openUploadFile(uri);
  const contentType = guessMimeType(name, mimeType);

  let ticket;
  try {
    const response = await apiClient.post(requestPath, { ...fields, contentType, sizeBytes: file.size });
    ticket = response.data;
  } catch (error) {
    throw normalizeError(error);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await expoFetch(ticket.uploadUrl, {
      method: ticket.method || "PUT",
      headers: sendableHeaders(ticket.headers),
      body: file,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new ApiError({
        status: response.status,
        code: "UPLOAD_REJECTED",
        message: STORAGE_REJECTED_MESSAGE,
        retryable: true,
      });
    }
  } catch (error) {
    if (isAbortError(error)) throw new Error(timeoutMessage);
    throw normalizeError(error);
  } finally {
    clearTimeout(timer);
  }
  return ticket.uploadId;
}

export async function postJson(path, body, { timeoutMs, timeoutMessage } = {}) {
  try {
    const response = await apiClient.post(path, body, timeoutMs ? { timeout: timeoutMs } : undefined);
    return response.data;
  } catch (error) {
    if (timeoutMessage && error?.code === "ECONNABORTED") throw new Error(timeoutMessage);
    throw normalizeError(error);
  }
}
