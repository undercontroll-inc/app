import { apiClient } from "../providers/api";
import { postJson, requestAndUpload } from "./directUpload";

const unwrap = (data) => data?.data ?? data;

class OrderService {
  async list({ userId, page = 0, size = 50, signal } = {}) {
    const response = await apiClient.get("/orders", {
      signal,
      params: {
        page,
        size,
        ...(userId != null ? { userId } : {}),
      },
    });
    return response.data ?? { data: [], totalElements: 0, totalPages: 0, page, size };
  }

  async getById(orderId, { signal } = {}) {
    const response = await apiClient.get(`/orders/${orderId}`, { signal });
    return response.data?.data ?? response.data;
  }

  async create(payload) {
    const response = await apiClient.post("/orders", payload);
    return unwrap(response.data);
  }

  async update(orderId, payload) {
    const response = await apiClient.patch(`/orders/${orderId}`, payload);
    return response.data;
  }

  async remove(orderId) {
    await apiClient.delete(`/orders/${orderId}`);
  }

  async transition(orderId, { to, outcome, note } = {}) {
    const response = await apiClient.post(`/orders/${orderId}/transitions`, {
      to,
      ...(outcome ? { outcome } : {}),
      ...(note ? { note } : {}),
    });
    return unwrap(response.data);
  }

  async sendBudget(orderId) {
    const response = await apiClient.post(`/orders/${orderId}/budget/send`);
    return response.data;
  }

  async decideBudget(orderId, { decision, note } = {}) {
    const response = await apiClient.post(`/orders/${orderId}/budget/decision`, {
      decision,
      ...(note ? { note } : {}),
    });
    return unwrap(response.data);
  }

  async trackingLink(orderId) {
    const response = await apiClient.post(`/orders/${orderId}/tracking-link`);
    return response.data;
  }

  async lookup(token, { signal } = {}) {
    const response = await apiClient.get("/orders/lookup", { signal, params: { token } });
    return response.data;
  }

  async readLabel({ uri, name, mimeType }) {
    const timeoutMessage = "A leitura da etiqueta demorou demais. Preencha os campos ou tente de novo.";
    const uploadId = await requestAndUpload("/orders/label-reading/uploads", {
      uri,
      name,
      mimeType,
      fields: { fileName: name || null },
      timeoutMs: 25000,
      timeoutMessage,
    });
    return postJson("/orders/label-reading", { uploadId }, { timeoutMs: 25000, timeoutMessage });
  }

  async exportPdf(orderId) {
    const response = await apiClient.get(`/orders/${orderId}/export`, {
      responseType: "arraybuffer",
    });
    return response.data;
  }
}

export const orderService = new OrderService();
