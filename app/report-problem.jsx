import { useRef, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../contexts/AuthContext";
import Button from "../components/ui/Button";
import Field from "../components/ui/Field";
import FormScreen from "../components/ui/FormScreen";
import Text from "../components/ui/Text";
import { normalizeError } from "../providers/apiError";
import { newReportId, sendDevelopmentStackTrace, sendTicket } from "../services/TicketService";

export default function ReportProblem() {
  const { isAuthenticated } = useAuth();
  const { from } = useLocalSearchParams();
  const router = useRouter();
  const [content, setContent] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [sending, setSending] = useState(false);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const simulationId = useRef(null);
  const pending = useRef(false);
  const reportId = useRef(null);

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace("/orders");
  }

  async function submit(simulation = false) {
    if (pending.current || receipt || (simulation ? !__DEV__ : !content.trim())) return;
    setSimulating(simulation);
    pending.current = true;
    setSending(true);
    setFeedback("");
    try {
      if (simulation) {
        simulationId.current ??= newReportId();
        setReceipt(await sendDevelopmentStackTrace(simulationId.current));
      } else {
        reportId.current ??= newReportId();
        setReceipt(
          await sendTicket({
            origin: "MANUAL",
            clientReportId: reportId.current,
            screenOpened: from,
            content: content.trim(),
          }),
        );
      }
    } catch (error) {
      const { status, message } = normalizeError(error);
      setAwaitingConfirmation(status === 0 || status >= 500);
      setFeedback(
        status === 400 && message.includes("phone number or email")
          ? "Sua conta precisa ter um e-mail ou telefone cadastrado para abrir um chamado."
          : "Não foi possível confirmar o envio. Tente novamente.",
      );
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  if (!isAuthenticated) return null;
  return (
    <FormScreen
      title={receipt ? "Chamado aberto" : "Relatar um problema"}
      onCancel={receipt ? undefined : close}
      feedback={feedback}
      footer={
        receipt ? (
          <Button label="Concluir" onPress={close} />
        ) : (
          <Button
            label={feedback && !simulating ? "Tentar novamente" : "Enviar chamado"}
            disabled={!content.trim() || (simulating && awaitingConfirmation)}
            loading={sending && !simulating}
            onPress={() => submit()}
          />
        )
      }
    >
      {receipt ? (
        <Text selectable>Protocolo: {receipt.id}</Text>
      ) : (
        <>
          <Field
            label="O que aconteceu?"
            accessibilityLabel="O que aconteceu?"
            multiline
            maxLength={4000}
            value={content}
            editable={!sending && !awaitingConfirmation}
            onChangeText={setContent}
            hint="A tela de origem, a versão do app e os dados técnicos do aparelho acompanham o relato."
          />
          {__DEV__ && (
            <Button
              label="DEV · Simular erro e enviar stack trace"
              variant="secondary"
              disabled={sending || (!simulating && awaitingConfirmation)}
              loading={sending && simulating}
              onPress={() => submit(true)}
            />
          )}
        </>
      )}
    </FormScreen>
  );
}
