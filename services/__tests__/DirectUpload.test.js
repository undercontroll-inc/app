import { fetch } from "expo/fetch";
import { apiClient } from "../../providers/api";
import { orderPhotoService } from "../OrderPhotoService";
import { orderService } from "../OrderService";

jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));
jest.mock("expo-file-system", () => ({
  File: jest.fn().mockImplementation((uri) => ({ uri, exists: true, size: 183442 })),
}));

const ticket = {
  uploadId: "8a2f3c1e-0000-4000-8000-000000000002",
  uploadUrl: "http://192.168.0.10:9000/undercontroll-uploads/order-photos/1/a.jpg?X-Amz-Signature=abc",
  method: "PUT",
  headers: { "Content-Type": "image/jpeg", "Content-Length": "183442" },
  expiresAt: "2026-11-08T22:05:00Z",
};

let post;

beforeEach(() => {
  fetch.mockReset().mockResolvedValue({ ok: true, status: 200 });
  post = jest.spyOn(apiClient, "post");
});

afterEach(() => {
  post.mockRestore();
});

describe("order photos", () => {
  it("requests a ticket with the kind, uploads to storage and completes", async () => {
    const photo = { id: 3, kind: "DEVICE", url: "http://192.168.0.10:9000/x" };
    post.mockResolvedValueOnce({ data: ticket }).mockResolvedValueOnce({ data: photo });

    const result = await orderPhotoService.upload(1, {
      uri: "file:///cache/a.jpg",
      name: "a.jpg",
      mimeType: "image/jpeg",
      kind: "DEVICE",
    });

    expect(result).toEqual(photo);
    expect(post).toHaveBeenNthCalledWith(1, "/orders/1/photos/uploads", {
      kind: "DEVICE",
      contentType: "image/jpeg",
      sizeBytes: 183442,
    });
    expect(fetch).toHaveBeenCalledWith(
      ticket.uploadUrl,
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "image/jpeg" },
      }),
    );
    expect(post).toHaveBeenNthCalledWith(
      2,
      `/orders/1/photos/uploads/${ticket.uploadId}/complete`,
      undefined,
      undefined,
    );
  });

  it("maps the photo limit conflict without touching the storage", async () => {
    post.mockRejectedValueOnce(
      Object.assign(new Error("409"), {
        response: { status: 409, data: { status: 409, code: "ORDER_PHOTO_LIMIT", message: "Limite de 6 fotos" } },
      }),
    );

    const error = await orderPhotoService
      .upload(1, { uri: "file:///cache/a.jpg", name: "a.jpg", mimeType: "image/jpeg", kind: "DEVICE" })
      .catch((err) => err);

    expect(error).toMatchObject({ status: 409, code: "ORDER_PHOTO_LIMIT" });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("label reading", () => {
  it("uploads the scan and reads it by uploadId", async () => {
    const reading = { isLabel: true, brand: "Arno" };
    post.mockResolvedValueOnce({ data: ticket }).mockResolvedValueOnce({ data: reading });

    const result = await orderService.readLabel({
      uri: "file:///cache/label.jpg",
      name: "label.jpg",
      mimeType: "image/jpeg",
    });

    expect(result).toEqual(reading);
    expect(post.mock.calls[0][0]).toBe("/orders/label-reading/uploads");
    expect(post).toHaveBeenNthCalledWith(2, "/orders/label-reading", { uploadId: ticket.uploadId }, { timeout: 25000 });
  });

  it("turns an API timeout into the friendly message", async () => {
    post
      .mockResolvedValueOnce({ data: ticket })
      .mockRejectedValueOnce(Object.assign(new Error("timeout of 25000ms exceeded"), { code: "ECONNABORTED" }));

    await expect(
      orderService.readLabel({ uri: "file:///cache/label.jpg", name: "label.jpg", mimeType: "image/jpeg" }),
    ).rejects.toThrow("A leitura da etiqueta demorou demais");
  });
});
