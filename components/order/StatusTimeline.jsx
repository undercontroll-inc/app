import { StyleSheet, View } from "react-native";
import Text from "../ui/Text";
import { FormRow, FormSection } from "../ui/FormRows";
import { ORDER_OUTCOME_LABEL, ORDER_STATUS, normalizeStatus } from "../../utils/orders";
import { formatMessageDay } from "../../utils/chat";
import { colors } from "../../theme";

const ACTOR_LABEL = { SHOP: "pela loja", CUSTOMER_LINK: "pelo cliente no link" };

export default function StatusTimeline({ history = [] }) {
  if (!history.length) return null;
  const items = [...history].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return (
    <FormSection title="Histórico">
      {items.map((event, index) => {
        const meta = ORDER_STATUS[normalizeStatus(event.to)];
        const outcome = event.outcome ? ` · ${ORDER_OUTCOME_LABEL[event.outcome] ?? event.outcome}` : "";
        return (
          <FormRow key={`${event.createdAt}-${index}`} minHeight={60}>
            <View style={[styles.dot, { backgroundColor: meta.color }]} />
            <View style={styles.text}>
              <Text variant="body" weight="600">
                {meta.label}
                {outcome}
              </Text>
              <Text tone="muted" variant="subhead">
                {[formatMessageDay(event.createdAt), ACTOR_LABEL[event.actor]].filter(Boolean).join(" · ")}
              </Text>
              {event.note ? (
                <Text tone="muted" variant="footnote">
                  {event.note}
                </Text>
              ) : null}
            </View>
          </FormRow>
        );
      })}
    </FormSection>
  );
}

const styles = StyleSheet.create({
  dot: { borderColor: colors.surface, borderRadius: 7, borderWidth: 2, height: 14, width: 14 },
  text: { flex: 1, gap: 2 },
});
