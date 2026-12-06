import { fetch } from "expo/fetch";
import { apiClient } from "../../providers/api";
import { stockImportErrorMessage, stockImportService } from "../StockImportService";

jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("expo-file-system", () => ({
  File: jest.fn().mockImplementation((uri) => ({
    uri,
    exists: true,
    size: uri.includes("huge") ? 11 * 1024 * 1024 : 4096,
  })),
}));

const ticket = {
  uploadId: "8a2f3c1e-0000-4000-8000-000000000001",
  uploadUrl: "http://minio.local:9000/undercontroll-uploads/stock-imports/1/x.jpg?X-Amz-Signature=abc",
  method: "PUT",
  headers: { "Content-Type": "image/jpeg", "Content-Length": "4096", "x-amz-server-side-encryption": "AES256" },
  expiresAt: "2026-11-08T22:05:00Z",
};

function storageResponse(status) {
  return { ok: status >= 200 && status < 300, status, text: async () => "" };
}

function axiosError(status, data) {
  return Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
}

let post;

beforeEach(() => {
  fetch.mockReset();
  post = jest.spyOn(apiClient, "post");
});

afterEach(() => {
  post.mockRestore();
});

describe("StockImportService.upload", () => {
  it("requests a presigned URL, PUTs the file with the signed headers and creates the import", async () => {
    post.mockResolvedValueOnce({ data: ticket }).mockResolvedValueOnce({ data: { id: 9, status: "PROCESSING" } });
    fetch.mockResolvedValue(storageResponse(200));

    const dto = await stockImportService.upload({
      uri: "file:///cache/nota.jpg",
      name: "nota.jpg",
      mimeType: "image/jpeg",
    });

    expect(dto).toEqual({ id: 9, status: "PROCESSING" });
    expect(post).toHaveBeenNthCalledWith(1, "/stock-imports/uploads", {
      fileName: "nota.jpg",
      contentType: "image/jpeg",
      sizeBytes: 4096,
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(ticket.uploadUrl);
    expect(init.method).toBe("PUT");
    expect(init.headers).toEqual({ "Content-Type": "image/jpeg", "x-amz-server-side-encryption": "AES256" });
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.body).toMatchObject({ uri: "file:///cache/nota.jpg" });
    expect(post).toHaveBeenNthCalledWith(2, "/stock-imports", { uploadId: ticket.uploadId }, undefined);
  });

  it("infers the mime type from the extension when the picker does not report it", async () => {
    post.mockResolvedValueOnce({ data: ticket }).mockResolvedValueOnce({ data: { id: 10 } });
    fetch.mockResolvedValue(storageResponse(200));

    await stockImportService.upload({ uri: "file:///cache/nfe.xml", name: "nfe.xml" });

    expect(post.mock.calls[0][1]).toMatchObject({ contentType: "application/xml" });
  });

  it("rejects files over 10 MB before requesting an upload", async () => {
    await expect(stockImportService.upload({ uri: "file:///cache/huge.pdf", name: "huge.pdf" })).rejects.toThrow(
      "10 MB",
    );
    expect(post).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("surfaces backend validation codes with friendly messages", async () => {
    post.mockRejectedValueOnce(
      axiosError(400, { status: 400, code: "UPLOAD_INVALID", message: "Unsupported content type image/gif" }),
    );

    const error = await stockImportService
      .upload({ uri: "file:///cache/nota.gif", name: "nota.gif", mimeType: "image/gif" })
      .catch((err) => err);

    expect(error).toMatchObject({ status: 400, code: "UPLOAD_INVALID" });
    expect(stockImportErrorMessage(error)).toBe("Formato não suportado. Envie foto, PDF ou XML da nota.");
    expect(stockImportErrorMessage({ code: "STOCK_IMPORT_UNAVAILABLE" })).toMatch(/indisponível/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not create the import when the storage rejects the PUT", async () => {
    post.mockResolvedValueOnce({ data: ticket });
    fetch.mockResolvedValue(storageResponse(403));

    const error = await stockImportService
      .upload({ uri: "file:///cache/nota.jpg", name: "nota.jpg", mimeType: "image/jpeg" })
      .catch((err) => err);

    expect(error).toMatchObject({ status: 403, code: "UPLOAD_REJECTED" });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
