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
