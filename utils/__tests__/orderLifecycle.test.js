import { canTransition, nextActions, nextStepHint, normalizeStatus, statusDisplay, toOrderCard } from "../orders";
import { parseTrackingToken } from "../tracking";
import { whatsappUrl } from "../contact";
import { qrPath } from "../qr";
import { orderLabelHtml } from "../orderLabel";

describe("order lifecycle", () => {
  it("maps legacy statuses to the new lifecycle", () => {
    expect(normalizeStatus("PENDING")).toBe("RECEIVED");
    expect(normalizeStatus("IN_ANALYSIS")).toBe("RECEIVED");
    expect(normalizeStatus("COMPLETED")).toBe("READY_FOR_PICKUP");
    expect(normalizeStatus("Aguardando aprovação")).toBe("AWAITING_APPROVAL");
    expect(normalizeStatus(undefined)).toBe("RECEIVED");
  });

  it("only allows the transitions of the real shop flow", () => {
    expect(canTransition("RECEIVED", "AWAITING_APPROVAL")).toBe(true);
    expect(canTransition("AWAITING_APPROVAL", "IN_REPAIR")).toBe(true);
    expect(canTransition("AWAITING_APPROVAL", "READY_FOR_PICKUP")).toBe(true);
    expect(canTransition("IN_REPAIR", "DELIVERED")).toBe(false);
    expect(canTransition("DELIVERED", "RECEIVED")).toBe(false);
  });

  it("offers one primary next step per status", () => {
    const primary = (status) => nextActions({ status }).find((action) => action.primary)?.key;
    expect(primary("RECEIVED")).toBe("sendBudget");
    expect(primary("AWAITING_APPROVAL")).toBe("resendBudget");
    expect(primary("IN_REPAIR")).toBe("markReady");
    expect(primary("READY_FOR_PICKUP")).toBe("notifyPickup");
    expect(nextActions({ status: "DELIVERED" })).toEqual([]);
  });

  it("tells how long the customer has not answered", () => {
    const now = new Date(2026, 10, 7, 12).getTime();
    expect(
      nextStepHint({ status: "AWAITING_APPROVAL", budgetSentAt: new Date(2026, 10, 5, 9).toISOString() }, now),
    ).toBe("Cliente ainda não respondeu · 2 dias");
  });

  it("marks declined repairs on the status label and card", () => {
    expect(statusDisplay({ status: "READY_FOR_PICKUP", outcome: "NOT_REPAIRED" })).toBe(
      "Pronto para retirada · não consertado",
    );
    expect(toOrderCard({ id: 1, status: "DELIVERED", outcome: "REPAIRED" })).toMatchObject({
      statusCode: "DELIVERED",
      status: "Entregue",
      hint: null,
    });
  });
});

describe("tracking and sharing helpers", () => {
  it("extracts the token from a tracking URL or raw token", () => {
    expect(parseTrackingToken("https://api.pelluci.com/p/yWNyHYSJdQqqosbarWXWer")).toBe("yWNyHYSJdQqqosbarWXWer");
    expect(parseTrackingToken("http://192.168.0.10:3001/p/yWNyHYSJdQqqosbarWXWer?x=1")).toBe("yWNyHYSJdQqqosbarWXWer");
    expect(parseTrackingToken("yWNyHYSJdQqqosbarWXWer")).toBe("yWNyHYSJdQqqosbarWXWer");
    expect(parseTrackingToken("https://example.com/qualquer")).toBeNull();
    expect(parseTrackingToken("OS 123")).toBeNull();
  });

  it("builds a WhatsApp link with the prefilled message", () => {
    expect(whatsappUrl("(11) 98765-4321", "Olá! Orçamento: R$ 10")).toBe(
      "https://wa.me/5511987654321?text=Ol%C3%A1!%20Or%C3%A7amento%3A%20R%24%2010",
    );
    expect(whatsappUrl("", "x")).toBeNull();
  });

  it("renders a printable label with the QR and the order number", () => {
    const { path, viewBox } = qrPath("https://api.pelluci.com/p/yWNyHYSJdQqqosbarWXWer");
    expect(path.length).toBeGreaterThan(100);
    expect(viewBox).toBeGreaterThan(20);
    const html = orderLabelHtml(
      { id: 42, user: { name: "Maria", lastName: "Silva" }, appliances: [{ type: "Liquidificador", brand: "Arno" }] },
      "https://api.pelluci.com/p/yWNyHYSJdQqqosbarWXWer",
    );
    expect(html).toContain("OS #42");
    expect(html).toContain("Maria");
    expect(html).toContain("<svg");
    expect(html).toContain("size: 62mm 29mm");
  });
});
