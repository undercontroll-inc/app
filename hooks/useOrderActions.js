import { useCallback, useState } from "react";
import { AccessibilityInfo, Alert } from "react-native";
import * as Print from "expo-print";
import { useActionMenu } from "../components/ActionMenu";
import { getErrorMessage } from "../providers/api";
import { haptics } from "../utils/haptics";
import { orderLabelHtml } from "../utils/orderLabel";
import { ORDER_STATUS, formatCurrency, formatUserName } from "../utils/orders";
import { fallbackTrackingText, sendViaWhatsApp } from "../utils/whatsapp";
import { useBudgetDecision, useOrderTransition, useSendBudget, useTrackingLink } from "./queries/useOrders";

const ERROR_MESSAGES = {
  ORDER_BUDGET_EMPTY: "Adicione a mão de obra ou as peças antes de enviar o orçamento.",
  ORDER_CONCURRENT_UPDATE: "Outra pessoa (ou o cliente pelo link) mudou essa OS agora. Atualizamos as informações.",
  ORDER_INVALID_TRANSITION: "Essa etapa já mudou. Atualizamos a OS para você ver a situação atual.",
  ORDER_NOT_FOUND: "Essa OS não existe mais.",
};

function confirm(title, message, confirmLabel, { destructive = false } = {}) {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancelar", style: "cancel", onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? "destructive" : "default", onPress: () => resolve(true) },
    ]);
  });
}

function announce(status) {
  const label = ORDER_STATUS[status]?.label;
  if (label) AccessibilityInfo.announceForAccessibility?.(`OS agora está: ${label}`);
}

export default function useOrderActions({ onError } = {}) {
  const transition = useOrderTransition();
  const sendBudget = useSendBudget();
  const decision = useBudgetDecision();
  const trackingLink = useTrackingLink();
  const menu = useActionMenu();
  const [printing, setPrinting] = useState(false);

  const fail = useCallback(
    (error) => {
      haptics.error();
      const message =
        ERROR_MESSAGES[error?.code] ??
        (error?.status === 409
          ? "Essa OS mudou enquanto você mexia nela. Atualizamos as informações."
          : getErrorMessage(error));
      onError?.(message);
    },
    [onError],
  );

  const shareLink = useCallback(
    async (order, link) => {
      const data = link ?? (await trackingLink.mutateAsync(order.id));
      const text = data?.whatsappText || fallbackTrackingText(order, data?.trackingUrl);
      await sendViaWhatsApp({ phone: order.user?.phone, text });
      return data;
    },
    [trackingLink],
  );

  const move = useCallback(
    async (order, to, outcome) => {
      await transition.mutateAsync({ orderId: order.id, to, outcome });
      haptics.success();
      announce(to);
    },
    [transition],
  );

  const printLabel = useCallback(
    async (order) => {
      setPrinting(true);
      try {
        const link = order.trackingUrl ? { trackingUrl: order.trackingUrl } : await trackingLink.mutateAsync(order.id);
        await Print.printAsync({ html: orderLabelHtml(order, link.trackingUrl) });
      } catch (error) {
        if (!/cancel/i.test(String(error?.message))) fail(error);
      } finally {
        setPrinting(false);
      }
    },
    [fail, trackingLink],
  );

  const run = useCallback(
    async (key, order) => {
      const client = formatUserName(order.user);
      try {
        switch (key) {
          case "sendBudget": {
            const total = formatCurrency(order.totalValue);
            const ok = await confirm(
              "Enviar orçamento?",
              `${client} vai receber pelo WhatsApp o orçamento de ${total} com um link para aprovar ou recusar.`,
              "Enviar",
            );
            if (!ok) return;
            const link = await sendBudget.mutateAsync(order.id);
            haptics.success();
            announce("AWAITING_APPROVAL");
            await shareLink(order, link);
            return;
          }
          case "resendBudget":
          case "notifyPickup":
          case "shareTracking":
            await shareLink(order);
            return;
          case "noRepair": {
            const ok = await confirm(
              "Aparelho sem conserto?",
              "A OS vai para “Pronto para retirada” como não consertado. O cliente não paga nada.",
              "Confirmar",
            );
            if (ok) await move(order, "READY_FOR_PICKUP", "NOT_REPAIRED");
            return;
          }
          case "repairFailed": {
            const ok = await confirm(
              "Não foi possível consertar?",
              "A OS vai para “Pronto para retirada” como não consertado. Avise o cliente para buscar.",
              "Confirmar",
              { destructive: true },
            );
            if (!ok) return;
            await move(order, "READY_FOR_PICKUP", "NOT_REPAIRED");
            const notify = await confirm("Avisar o cliente?", `Quer avisar ${client} pelo WhatsApp?`, "Avisar agora");
            if (notify) await shareLink(order);
            return;
          }
          case "redoBudget": {
            const ok = await confirm(
              "Refazer orçamento?",
              "A OS volta para avaliação. Depois envie o novo orçamento ao cliente.",
              "Refazer",
            );
            if (ok) await move(order, "RECEIVED");
            return;
          }
          case "registerDecision":
            menu.show({
              title: "O que o cliente respondeu?",
              message: client,
              options: [
                {
                  label: "Aprovou o conserto",
                  onPress: async () => {
                    try {
                      await decision.mutateAsync({ orderId: order.id, decision: "APPROVED" });
                      haptics.success();
                      announce("IN_REPAIR");
                    } catch (error) {
                      fail(error);
                    }
                  },
                },
                {
                  label: "Recusou o conserto",
                  destructive: true,
                  onPress: async () => {
                    const ok = await confirm(
                      "Cliente recusou?",
                      "O aparelho fica pronto para retirada, sem conserto e sem cobrança.",
                      "Confirmar recusa",
                      { destructive: true },
                    );
                    if (!ok) return;
                    try {
                      await decision.mutateAsync({ orderId: order.id, decision: "DECLINED" });
                      haptics.success();
                      announce("READY_FOR_PICKUP");
                    } catch (error) {
                      fail(error);
                    }
                  },
                },
                { label: "Cancelar", cancel: true },
              ],
            });
            return;
          case "markReady": {
            await move(order, "READY_FOR_PICKUP", "REPAIRED");
            const notify = await confirm(
              "Conserto pronto!",
              `Quer avisar ${client} pelo WhatsApp que já pode buscar?`,
              "Avisar agora",
            );
            if (notify) await shareLink(order);
            return;
          }
          case "markDelivered": {
            const ok = await confirm("Aparelho entregue?", `Confirme que ${client} já buscou o aparelho.`, "Entregue");
            if (ok) await move(order, "DELIVERED");
            return;
          }
          case "printLabel":
            await printLabel(order);
            return;
          default:
        }
      } catch (error) {
        fail(error);
      }
    },
    [decision, fail, menu, move, printLabel, sendBudget, shareLink],
  );

  const busy = transition.isPending || sendBudget.isPending || decision.isPending || trackingLink.isPending || printing;

  return { run, busy, menu, printLabel };
}
