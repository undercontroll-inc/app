import { memo } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Card from "./ui/Card";
import Icon from "./ui/Icon";
import StatusBadge from "./ui/StatusBadge";
import SwipeRow from "./ui/SwipeRow";
import Text from "./ui/Text";
import { getStatusColors, nextActions } from "../utils/orders";
import { colors } from "../theme";

const SWIPE_LABELS = {
  sendBudget: "Orçamento",
  resendBudget: "Reenviar",
  markReady: "Pronto",
  notifyPickup: "Avisar",
};

function OrderCard({ order, raw, onPress, onLongPress, onAction, onDelete }) {
  const status = getStatusColors(order.statusCode ?? order.status);
  const primary = raw ? nextActions(raw).find((action) => action.primary) : null;
  const actions = [];
  if (primary && onAction) {
    actions.push({
      label: SWIPE_LABELS[primary.key] ?? primary.label,
      icon: primary.icon,
      color: status.color,
      onPress: () => onAction(primary.key, raw),
    });
  }
  if (onDelete) actions.push({ label: "Excluir", icon: "trash", color: colors.danger, onPress: () => onDelete(order) });

  return (
    <SwipeRow
      accessibilityLabel={`Ordem ${order.id}, ${order.client}, ${order.status}`}
      actions={actions}
      onPress={() => onPress?.(order)}
      style={styles.wrap}
    >
      <Card
        accessibilityLabel={`Ordem ${order.id}, ${order.client}, ${order.status}`}
        onLongPress={Platform.OS === "ios" ? undefined : () => onLongPress?.(order)}
        onPress={Platform.OS === "ios" ? undefined : () => onPress?.(order)}
        style={styles.card}
      >
        <View style={styles.top}>
          <Text tone="muted" variant="subhead" weight="600">
            OS #{order.id}
          </Text>
          <StatusBadge background={status.background} color={status.color} label={order.status} />
        </View>
        <View style={styles.main}>
          <View style={styles.text}>
            <Text numberOfLines={1} variant="headline">
              {order.client}
            </Text>
            <Text numberOfLines={1} tone="muted" variant="subhead">
              {order.device}
            </Text>
            {order.hint ? (
              <Text numberOfLines={1} style={{ color: status.color }} variant="footnote" weight="600">
                {order.hint}
              </Text>
            ) : order.date ? (
              <Text tone="muted" variant="footnote">
                Recebido em {order.date}
              </Text>
            ) : null}
          </View>
          <Icon color={colors.subtle} name="chevronRight" size={14} />
        </View>
      </Card>
    </SwipeRow>
  );
}

export default memo(OrderCard);

const styles = StyleSheet.create({
  wrap: { marginBottom: 12 },
  card: { gap: 10 },
  top: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  main: { alignItems: "center", flexDirection: "row", gap: 12 },
  text: { flex: 1, gap: 3 },
});
