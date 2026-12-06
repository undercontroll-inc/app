import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { pushTokenService } from "../services/PushTokenService";

const REGISTERED_KEY = "push:registered";
const PROMPT_KEY = "push:promptShown";
export const ORDERS_CHANNEL = "orders";

export function pushProjectId() {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? null;
}

export function pushUnavailableReason() {
  if (Platform.OS === "web") return "web";
  if (!Device.isDevice) return "simulator";
  if (Platform.OS === "android" && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return "expo-go-android";
  }
  if (!pushProjectId()) return "missing-project-id";
  return null;
}

export async function ensureAndroidChannel() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(ORDERS_CHANNEL, {
    name: "Ordens de serviço",
    description: "Avisos quando um cliente aprova ou recusa um orçamento",
    importance: AndroidImportance.HIGH,
    sound: "default",
    vibrationPattern: [0, 250, 150, 250],
    lightColor: "#ef7f19",
  });
}

export async function getPushPermission() {
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

export async function wasPromptShown() {
  return (await AsyncStorage.getItem(PROMPT_KEY).catch(() => null)) === "1";
}

export async function markPromptShown() {
  await AsyncStorage.setItem(PROMPT_KEY, "1").catch(() => {});
}

export async function registerPushToken({ userId, askPermission = false } = {}) {
  if (pushUnavailableReason()) return null;
  await ensureAndroidChannel();
  let status = await getPushPermission();
  if (status !== "granted" && askPermission) {
    status = (await Notifications.requestPermissionsAsync()).status;
  }
  if (status !== "granted") return null;

  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: pushProjectId() });
  const stamp = `${userId ?? ""}:${token}`;
  const previous = await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null);
  if (previous !== stamp) {
    await pushTokenService.register({
      token,
      platform: Platform.OS === "ios" ? "IOS" : "ANDROID",
      deviceName: Device.deviceName ?? undefined,
    });
    await AsyncStorage.setItem(REGISTERED_KEY, stamp).catch(() => {});
  }
  return token;
}

export async function unregisterPushToken() {
  const stamp = await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null);
  if (!stamp) return;
  const token = stamp.slice(stamp.indexOf(":") + 1);
  try {
    await pushTokenService.unregister(token);
  } finally {
    await AsyncStorage.removeItem(REGISTERED_KEY).catch(() => {});
  }
}

export function notificationUrl(data) {
  const url = typeof data?.url === "string" ? data.url : null;
  if (url && /^\/orders\/\d+$/.test(url)) return url;
  if (data?.orderId != null && /^\d+$/.test(String(data.orderId))) return `/orders/${data.orderId}`;
  return null;
}
