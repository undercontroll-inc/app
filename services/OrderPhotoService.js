import { apiClient } from "../providers/api";
import { postJson, requestAndUpload } from "./directUpload";

class OrderPhotoService {
  async list(orderId, { signal } = {}) {
    const response = await apiClient.get(`/orders/${orderId}/photos`, { signal });
    const data = response.data?.data ?? response.data;
    return Array.isArray(data) ? data : (data?.items ?? []);
  }

  async upload(orderId, { uri, name, mimeType, kind }) {
    const uploadId = await requestAndUpload(`/orders/${orderId}/photos/uploads`, {
      uri,
      name,
      mimeType,
      fields: { kind },
      timeoutMessage: "O envio da foto demorou demais. Vamos tentar de novo.",
    });
    return postJson(`/orders/${orderId}/photos/uploads/${uploadId}/complete`);
  }

  async remove(orderId, photoId) {
    await apiClient.delete(`/orders/${orderId}/photos/${photoId}`);
  }
}

export const orderPhotoService = new OrderPhotoService();
