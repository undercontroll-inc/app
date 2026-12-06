import { fireEvent, render, screen } from "@testing-library/react-native";
import { useRouter } from "expo-router";
import ReportProblem from "../../app/report-problem";
import { newReportId, sendTicket } from "../../services/TicketService";

jest.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true }) }));
jest.mock("../../services/TicketService");
jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  useRouter: jest.fn(),
  useLocalSearchParams: () => ({ from: "(tabs)/orders" }),
}));

test("preserves the description and occurrence ID after a lost response and returns on confirmation", async () => {
  const back = jest.fn();
  useRouter.mockReturnValue({ canGoBack: () => true, back });
  newReportId.mockReturnValue("id-1");
  sendTicket.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce({ id: "protocol-1" });
  await render(<ReportProblem />);
  expect(screen.getByRole("button", { name: "Enviar chamado" })).toBeDisabled();
  const field = screen.getByLabelText("O que aconteceu?");
  expect(field.props.maxLength).toBe(4000);
  await fireEvent.changeText(field, "Problema ao salvar");
  await fireEvent.press(screen.getByRole("button", { name: "Enviar chamado" }));
  expect(screen.getByDisplayValue("Problema ao salvar")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(sendTicket.mock.calls[0]).toEqual(sendTicket.mock.calls[1]);
  expect(newReportId).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Protocolo: protocol-1")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Concluir" }));
  expect(back).toHaveBeenCalled();
});

test("explains the contact requirement returned by the core in Portuguese", async () => {
  useRouter.mockReturnValue({ canGoBack: () => true, back: jest.fn() });
  sendTicket.mockRejectedValueOnce({
    response: { status: 400, data: { message: "Update your profile with a phone number or email before reporting" } },
  });
  await render(<ReportProblem />);
  await fireEvent.changeText(screen.getByLabelText("O que aconteceu?"), "Problema no pedido");
  await fireEvent.press(screen.getByRole("button", { name: "Enviar chamado" }));
  expect(
    screen.getByText("Sua conta precisa ter um e-mail ou telefone cadastrado para abrir um chamado."),
  ).toBeTruthy();
});

test("development simulation sends a trace without a manual description and shows its receipt", async () => {
  const { sendDevelopmentStackTrace } = require("../../services/TicketService");
  sendDevelopmentStackTrace.mockResolvedValueOnce({ id: "dev-ticket" });
  newReportId.mockReturnValue("dev-id");
  await render(<ReportProblem />);
  await fireEvent.press(screen.getByRole("button", { name: "DEV · Simular erro e enviar stack trace" }));
  expect(sendDevelopmentStackTrace).toHaveBeenCalledWith("dev-id");
  expect(screen.getByText("Protocolo: dev-ticket")).toBeTruthy();
});

test("release builds hide the simulation control", async () => {
  const dev = global.__DEV__;
  try {
    global.__DEV__ = false;
    await render(<ReportProblem />);
    expect(screen.queryByText("DEV · Simular erro e enviar stack trace")).toBeNull();
  } finally {
    global.__DEV__ = dev;
  }
});
