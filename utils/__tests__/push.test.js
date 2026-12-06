import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { notificationUrl, pushUnavailableReason, registerPushToken, unregisterPushToken } from "../push";
import { pushTokenService } from "../../services/PushTokenService";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: "project-123" } } }, executionEnvironment: "bare" },
  ExecutionEnvironment: { Bare: "bare", Standalone: "standalone", StoreClient: "storeClient" },
}));

const mockConstants = jest.requireMock("expo-constants").default;

jest.mock("../../services/PushTokenService", () => ({
  pushTokenService: { register: jest.fn(async () => {}), unregister: jest.fn(async () => {}) },
}));

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockConstants.expoConfig = { extra: { eas: { projectId: "project-123" } } };
  Notifications.getPermissionsAsync.mockResolvedValue({ status: "granted" });
});

describe("push notifications", () => {
  it("opens only order deep links from notification data", () => {
    expect(notificationUrl({ url: "/orders/123" })).toBe("/orders/123");
    expect(notificationUrl({ orderId: 45 })).toBe("/orders/45");
    expect(notificationUrl({ url: "https://evil.example" })).toBeNull();
    expect(notificationUrl({})).toBeNull();
  });

  it("does not register without an EAS project id", async () => {
    mockConstants.expoConfig = { extra: {} };
    expect(pushUnavailableReason()).toBe("missing-project-id");
    expect(await registerPushToken({ userId: 1 })).toBeNull();
    expect(pushTokenService.register).not.toHaveBeenCalled();
  });

  it("registers the Expo token once per user and token", async () => {
    await registerPushToken({ userId: 1 });
    await registerPushToken({ userId: 1 });

    expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: "project-123" });
    expect(pushTokenService.register).toHaveBeenCalledTimes(1);
    expect(pushTokenService.register).toHaveBeenCalledWith(
      expect.objectContaining({ token: "ExponentPushToken[test-token]" }),
    );

    await registerPushToken({ userId: 2 });
    expect(pushTokenService.register).toHaveBeenCalledTimes(2);
  });

  it("asks for permission only when allowed to", async () => {
    Notifications.getPermissionsAsync.mockResolvedValue({ status: "undetermined" });
    Notifications.requestPermissionsAsync.mockResolvedValue({ status: "denied" });

    expect(await registerPushToken({ userId: 1 })).toBeNull();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();

    expect(await registerPushToken({ userId: 1, askPermission: true })).toBeNull();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(pushTokenService.register).not.toHaveBeenCalled();
  });

  it("removes the token from the backend on logout", async () => {
    await registerPushToken({ userId: 1 });
    await unregisterPushToken();

    expect(pushTokenService.unregister).toHaveBeenCalledWith("ExponentPushToken[test-token]");
    await unregisterPushToken();
    expect(pushTokenService.unregister).toHaveBeenCalledTimes(1);
  });
});
