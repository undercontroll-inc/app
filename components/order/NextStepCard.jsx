import { StyleSheet, View } from "react-native";
import Button from "../ui/Button";
import Icon from "../ui/Icon";
import Text from "../ui/Text";
import { nextActions, nextStepHint, normalizeStatus, ORDER_STATUS, statusDisplay } from "../../utils/orders";
import { colors, radius, shadow } from "../../theme";

export default function NextStepCard({ order, onAction, busy }) {
  const code = normalizeStatus(order?.status);
  const meta = ORDER_STATUS[code];
  const actions = nextActions(order);
  const primary = actions.find((action) => action.primary);
  const secondary = actions.filter((action) => !action.primary);
  const hint = nextStepHint(order);

  return (
    <View accessibilityLabel={`Status: ${statusDisplay(order)}`} style={styles.card}>
      <View style={styles.header}>
        <View style={[styles.iconWrap, { backgroundColor: meta.background }]}>
          <Icon color={meta.color} name={meta.icon} size={22} />
        </View>
        <View style={styles.titles}>
          <Text style={{ color: meta.color }} variant="headline" weight="700">
            {statusDisplay(order)}
          </Text>
          <Text tone="muted" variant="subhead">
            {hint || meta.description}
          </Text>
        </View>
      </View>
      {primary ? (
        <Button
          disabled={busy}
          icon={primary.icon}
          label={primary.label}
          loading={busy}
          onPress={() => onAction(primary.key, order)}
          testID={`next-${primary.key}`}
        />
      ) : null}
      {secondary.map((action) => (
        <Button
          disabled={busy}
          icon={action.icon}
          key={action.key}
          label={action.label}
          onPress={() => onAction(action.key, order)}
          size="md"
          testID={`next-${action.key}`}
          variant="secondary"
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { ...shadow, backgroundColor: colors.surface, borderRadius: radius.card, gap: 12, padding: 16 },
  header: { alignItems: "center", flexDirection: "row", gap: 12 },
  iconWrap: { alignItems: "center", borderRadius: 22, height: 44, justifyContent: "center", width: 44 },
  titles: { flex: 1, gap: 2 },
});
