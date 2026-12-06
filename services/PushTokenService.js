import { apiClient } from "../providers/api";

class PushTokenService {
  async register({ token, platform, deviceName }) {
    await apiClient.post("/users/me/push-tokens", { token, platform, ...(deviceName ? { deviceName } : {}) });
  }

  async unregister(token) {
    await apiClient.delete(`/users/me/push-tokens/${encodeURIComponent(token)}`);
  }
}

export const pushTokenService = new PushTokenService();
