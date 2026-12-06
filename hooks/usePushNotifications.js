import { useCallback, useEffect, useRef } from "react";
import { Alert, Linking } from "react-native";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import { queryKeys } from "./queries/keys";
import {
  getPushPermission,
  markPromptShown,
  notificationUrl,
  pushUnavailableReason,
  registerPushToken,
  wasPromptShown,
} from "../utils/push";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const PROMPT_DELAY_MS = 1500;

export function askToEnablePush(userId) {
  return new Promise((resolve) => {
    Alert.alert(
      "Receber avisos dos clientes?",
      "Avisamos na hora quando um cliente aprovar ou recusar um orçamento pelo link.",
      [
        { text: "Agora não", style: "cancel", onPress: () => resolve(false) },
        {
          text: "Ativar avisos",
          onPress: async () => {
            const token = await registerPushToken({ userId, askPermission: true }).catch(() => null);
            resolve(Boolean(token));
          },
        },
      ],
    );
  });
}

export async function openPushSettings(userId) {
  const status = await getPushPermission();
  if (status === "denied") {
    Alert.alert("Avisos desativados", "Ative as notificações da Pelluci nos Ajustes do celular.", [
      { text: "Agora não", style: "cancel" },
      { text: "Abrir Ajustes", onPress: () => Linking.openSettings() },
    ]);
    return;
  }
  if (status === "granted") {
    Alert.alert("Avisos ativados", "Você será avisado quando um cliente responder um orçamento.");
    return;
  }
  await askToEnablePush(userId);
}

export default function usePushNotifications() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledResponse = useRef(null);
  const userId = user?.id;

  const openFromData = useCallback(
    (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      const url = notificationUrl(data);
      if (url) router.push(url);
    },
    [queryClient],
  );

  useEffect(() => {
    if (!userId || pushUnavailableReason()) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const status = await getPushPermission();
      if (cancelled) return;
      if (status === "granted") {
        registerPushToken({ userId }).catch(() => {});
        return;
      }
      if (status === "undetermined" && !(await wasPromptShown())) {
        await markPromptShown();
        if (!cancelled) askToEnablePush(userId);
      }
    }, PROMPT_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userId]);

  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener(() => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
    });
    return () => received.remove();
  }, [queryClient]);

  useEffect(() => {
    const id = lastResponse?.notification?.request?.identifier;
    if (!id || handledResponse.current === id) return;
    if (lastResponse.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    handledResponse.current = id;
    openFromData(lastResponse.notification.request.content.data);
  }, [lastResponse, openFromData]);
}
