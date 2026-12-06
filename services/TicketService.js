import { uuid } from "expo";
import Constants from "expo-constants";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { apiClient } from "../providers/api";
import { getToken, getUserData } from "../utils/auth";

const screenParts = new Set(
  "orders clients stock chat dashboard new scan voice-note history edit report-problem [id] [conversationId]".split(
    " ",
  ),
);
const endpointParts = new Set(
  "analytics announcements latest chats conversations messages stream suggestions components dashboard metrics profit-margin average-order-price ongoing-orders average-repair-time charts revenue-evolution customer-type orders-by-status top-appliances top-components insights market jobs orders items demands photos uploads complete transitions budget send decision tracking-link lookup export transcriptions users me push-tokens password".split(
    " ",
  ),
);
const occurrences = new Map();
const windowMs = 5 * 60 * 1000;

export function screenTemplate(path = "") {
  const parts = String(path)
    .split(/[?#]/)[0]
    .split("/")
    .filter((part) => part && part !== "(tabs)");
  return "/" + parts.map((part) => (screenParts.has(part) ? part : ":id")).join("/");
}

export function newReportId() {
  return uuid.v4();
}

export async function sendTicket({ screenOpened, ...report }, config) {
  const metadata = {
    os: Platform.OS + " " + Platform.Version,
    deviceModel: Device.modelName,
    appVersion: Constants.expoConfig?.version,
    screenOpened: screenTemplate(screenOpened),
  };
  for (const key of Object.keys(metadata)) metadata[key] = metadata[key]?.slice(0, 255);
  const response = await apiClient.post("/tickets", { ...report, ...metadata }, config);
  return response.data;
}

// Keep code symbols and line/column positions. Messages, paths and URLs can contain customer data.
function stackFrames(stack) {
  return String(stack ?? "")
    .split("\n")
    .flatMap((line) => {
      const frame = line.match(/^\s*(?:at|in) ([\w.$<>]+)(?:\s+\(|$)/);
      if (!frame) return [];
      const position = line.match(/:(\d+:\d+)\)?\s*$/);
      return [position ? frame[1] + " " + position[1] : frame[1]];
    })
    .slice(0, 80)
    .join("\n");
}

export function sendDevelopmentStackTrace(clientReportId) {
  if (!__DEV__) throw new Error("Simulação disponível apenas em desenvolvimento.");
  const error = new Error("Simulação de stack trace");
  return sendTicket({
    origin: "AUTOMATIC",
    clientReportId,
    screenOpened: "/report-problem",
    content: "[DEV] Simulação de erro com stack trace",
    stackTrace: stackFrames(error.stack) || "sendDevelopmentStackTrace",
  });
}

async function reportAutomatic(userId, screenOpened, content, stackTrace, signature) {
  if (__DEV__ || userId == null || userId !== getUserData()?.id || !getToken()) return;
  const now = Date.now();
  for (const [key, entry] of occurrences) {
    if (!entry.pending && entry.until <= now) occurrences.delete(key);
  }
  const key = JSON.stringify([userId, screenOpened, content, signature]);
  if (occurrences.has(key)) return;
  const entry = { until: now + windowMs, pending: true };
  occurrences.set(key, entry);
  try {
    await sendTicket(
      {
        origin: "AUTOMATIC",
        clientReportId: newReportId(),
        content,
        screenOpened,
        stackTrace: stackTrace?.slice(0, 16000) || undefined,
      },
      { ticketOwner: userId },
    );
  } finally {
    entry.pending = false;
  }
}

export function reportHttpFailure({ userId, path, method, status, stack }, screen) {
  if (!(status >= 500 && status < 600) || !/^\/(?!\/)/.test(path)) return;
  const parts = path.split(/[?#]/)[0].split("/").filter(Boolean);
  if (!parts.length || ["tickets", "auth"].includes(parts[0])) return;
  const route = "/" + parts.map((part) => (endpointParts.has(part) ? part : ":id")).join("/");
  const verb = String(method || "GET").toUpperCase();
  const content = `HTTP ${status} · ${/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(verb) ? verb : "HTTP"} ${route}`;
  void reportAutomatic(userId, screen, content, stackFrames(stack), "").catch(() => {});
}

export function reportRenderFailure(error, componentStack, screen) {
  const components = stackFrames(componentStack);
  const trace = [stackFrames(error?.stack), components].filter(Boolean).join("\n\n");
  void reportAutomatic(getUserData()?.id, screen, "Falha ao renderizar a tela", trace, trace).catch(() => {});
}
