import { fireEvent, render, screen } from "@testing-library/react-native";
import NextStepCard from "../order/NextStepCard";

describe("NextStepCard", () => {
  it("shows the budget step for an order under evaluation", async () => {
    const onAction = jest.fn();
    const order = { id: 7, status: "RECEIVED" };
    await render(<NextStepCard onAction={onAction} order={order} />);

    expect(screen.getByText("Em avaliação")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("next-sendBudget"));
    expect(onAction).toHaveBeenCalledWith("sendBudget", order);
    expect(screen.getByTestId("next-noRepair")).toBeTruthy();
  });

  it("lets the shop register a phone answer while waiting for approval", async () => {
    const onAction = jest.fn();
    await render(<NextStepCard onAction={onAction} order={{ id: 7, status: "AWAITING_APPROVAL" }} />);

    expect(screen.getByText("Aguardando aprovação")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("next-registerDecision"));
    expect(onAction).toHaveBeenCalledWith("registerDecision", expect.objectContaining({ id: 7 }));
  });

  it("has no actions after delivery", async () => {
    await render(<NextStepCard onAction={jest.fn()} order={{ id: 7, status: "DELIVERED", outcome: "REPAIRED" }} />);

    expect(screen.getByText("Entregue")).toBeTruthy();
    expect(screen.queryByTestId(/next-/)).toBeNull();
  });
});
