export const ORDER_STATUS = {
  RECEIVED: {
    label: "Em avaliação",
    filter: "Em avaliação",
    color: "#2563eb",
    background: "#eaf1ff",
    icon: "search",
    description: "Aparelho na bancada, aguardando avaliação e orçamento.",
  },
  AWAITING_APPROVAL: {
    label: "Aguardando aprovação",
    filter: "Aguardando",
    color: "#b9620d",
    background: "#fff4e5",
    icon: "clock",
    description: "Orçamento enviado. Esperando o cliente aprovar ou recusar.",
  },
  IN_REPAIR: {
    label: "Em conserto",
    filter: "Em conserto",
    color: "#ef7f19",
    background: "#fff3e8",
    icon: "wrench",
    description: "Cliente aprovou. Conserto em andamento.",
  },
  READY_FOR_PICKUP: {
    label: "Pronto para retirada",
    filter: "Prontos",
    color: "#16845b",
    background: "#e7f6ef",
    icon: "checkCircle",
    description: "Pronto. Avise o cliente para buscar o aparelho.",
  },
  DELIVERED: {
    label: "Entregue",
    filter: "Entregues",
    color: "#5f728d",
    background: "#eef2f7",
    icon: "box",
    description: "Aparelho entregue ao cliente.",
  },
};

export const ORDER_STATUS_ORDER = ["RECEIVED", "AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP", "DELIVERED"];

const LEGACY_STATUS = {
  PENDING: "RECEIVED",
  IN_ANALYSIS: "RECEIVED",
  COMPLETED: "READY_FOR_PICKUP",
};

const LABEL_TO_CODE = Object.fromEntries(Object.entries(ORDER_STATUS).map(([code, meta]) => [meta.label, code]));

export function normalizeStatus(status) {
  if (!status) return "RECEIVED";
  if (ORDER_STATUS[status]) return status;
  if (LEGACY_STATUS[status]) return LEGACY_STATUS[status];
  return LABEL_TO_CODE[status] ?? "RECEIVED";
}

export const ORDER_STATUS_LABEL = Object.fromEntries([
  ...Object.entries(ORDER_STATUS).map(([code, meta]) => [code, meta.label]),
  ...Object.entries(LEGACY_STATUS).map(([code, next]) => [code, ORDER_STATUS[next].label]),
]);

export const ORDER_OUTCOME_LABEL = {
  REPAIRED: "Consertado",
  NOT_REPAIRED: "Não consertado",
};

export const ORDER_TRANSITIONS = {
  RECEIVED: ["AWAITING_APPROVAL", "READY_FOR_PICKUP"],
  AWAITING_APPROVAL: ["IN_REPAIR", "READY_FOR_PICKUP", "RECEIVED"],
  IN_REPAIR: ["READY_FOR_PICKUP"],
  READY_FOR_PICKUP: ["DELIVERED"],
  DELIVERED: [],
};

export function canTransition(from, to) {
  return ORDER_TRANSITIONS[normalizeStatus(from)]?.includes(to) ?? false;
}

export function statusMeta(status) {
  return ORDER_STATUS[normalizeStatus(status)];
}

export function getStatusColors(status) {
  const meta = statusMeta(status);
  return { color: meta.color, background: meta.background };
}

export function isOrderCompleted(status) {
  const code = normalizeStatus(status);
  return code === "READY_FOR_PICKUP" || code === "DELIVERED";
}

export function isOrderActive(status) {
  return !isOrderCompleted(status);
}

export function statusDisplay(order) {
  const code = normalizeStatus(order?.status);
  const label = ORDER_STATUS[code].label;
  if ((code === "READY_FOR_PICKUP" || code === "DELIVERED") && order?.outcome === "NOT_REPAIRED") {
    return `${label} · não consertado`;
  }
  return label;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysSince(value, now = Date.now()) {
  if (!value) return null;
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return null;
  return Math.max(0, Math.floor((now - time) / DAY_MS));
}

export function nextStepHint(order, now = Date.now()) {
  const code = normalizeStatus(order?.status);
  if (code === "RECEIVED") return "Próximo passo: enviar orçamento";
  if (code === "AWAITING_APPROVAL") {
    const days = daysSince(order?.budgetSentAt, now);
    if (days == null) return "Esperando resposta do cliente";
    if (days === 0) return "Orçamento enviado hoje";
    return `Cliente ainda não respondeu · ${days} ${days === 1 ? "dia" : "dias"}`;
  }
  if (code === "IN_REPAIR") return "Próximo passo: marcar como pronto";
  if (code === "READY_FOR_PICKUP") return "Aguardando o cliente buscar";
  return null;
}

export function nextActions(order) {
  const code = normalizeStatus(order?.status);
  switch (code) {
    case "RECEIVED":
      return [
        { key: "sendBudget", label: "Enviar orçamento", icon: "send", primary: true },
        { key: "noRepair", label: "Não tem conserto", icon: "close" },
      ];
    case "AWAITING_APPROVAL":
      return [
        { key: "resendBudget", label: "Reenviar pelo WhatsApp", icon: "whatsapp", primary: true },
        { key: "registerDecision", label: "Cliente respondeu por telefone", icon: "phone" },
        { key: "redoBudget", label: "Refazer orçamento", icon: "edit" },
      ];
    case "IN_REPAIR":
      return [
        { key: "markReady", label: "Marcar como pronto", icon: "checkCircle", primary: true },
        { key: "repairFailed", label: "Não foi possível consertar", icon: "close" },
      ];
    case "READY_FOR_PICKUP":
      return [
        { key: "notifyPickup", label: "Avisar cliente pelo WhatsApp", icon: "whatsapp", primary: true },
        { key: "markDelivered", label: "Marcar como entregue", icon: "box" },
      ];
    default:
      return [];
  }
}

export const ORDER_FILTERS = [
  { key: "ALL", label: "Todos", statuses: null },
  ...ORDER_STATUS_ORDER.map((code) => ({ key: code, label: ORDER_STATUS[code].filter, statuses: [code] })),
];

export function formatUserName(user) {
  if (!user) return "Cliente";
  return [user.name, user.lastName].filter(Boolean).join(" ").trim() || "Cliente";
}

export function formatAppliance(item) {
  if (!item) return "Sem aparelho";
  return [item.type, item.brand, item.model].filter(Boolean).join(" ").trim() || "Sem aparelho";
}

export function formatDateBR(value) {
  if (!value) return "";
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const day = String(value.getDate()).padStart(2, "0");
    const month = String(value.getMonth() + 1).padStart(2, "0");
    return `${day}/${month}/${value.getFullYear()}`;
  }
  const text = String(value);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(text)) return text;
  const iso = text.slice(0, 10);
  const [year, month, day] = iso.split("-");
  if (year && month && day) return `${day}/${month}/${year}`;
  return text;
}

export function formatCurrency(value) {
  const amount = Number(value) || 0;
  return `R$ ${amount.toFixed(2).replace(".", ",")}`;
}

export function toOrderCard(order) {
  const statusCode = normalizeStatus(order.status);
  return {
    id: String(order.id),
    client: formatUserName(order.user),
    phone: order.user?.phone ?? null,
    hasWhatsApp: Boolean(order.user?.hasWhatsApp),
    device: formatAppliance(order.appliances?.[0]),
    statusCode,
    status: statusDisplay(order),
    outcome: order.outcome ?? null,
    hint: nextStepHint(order),
    date: formatDateBR(order.receivedAt),
  };
}
