import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import OrderCard from "../../../components/OrderCard";
import { ActionMenuSheet, useActionMenu } from "../../../components/ActionMenu";
import Banner from "../../../components/ui/Banner";
import GlassFab from "../../../components/ui/GlassFab";
import Text from "../../../components/ui/Text";
import StateView from "../../../components/ui/StateView";
import { useDeleteOrder, useInfiniteOrders } from "../../../hooks/queries/useOrders";
import useOrderActions from "../../../hooks/useOrderActions";
import SearchField from "../../../components/SearchField";
import useRefreshOnFocus from "../../../hooks/useRefreshOnFocus";
import { getErrorMessage } from "../../../providers/api";
import { ORDER_FILTERS, nextActions, toOrderCard } from "../../../utils/orders";
import { haptics } from "../../../utils/haptics";
import { colors } from "../../../theme";

function FilterChip({ label, count, selected, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && styles.pressed]}
    >
      <Text tone={selected ? "inverse" : "default"} variant="subhead" weight={selected ? "700" : "500"}>
        {label}
      </Text>
      {count != null ? (
        <View style={[styles.count, selected && styles.countSelected]}>
          <Text style={selected ? styles.countTextSelected : null} tone="muted" variant="footnote" weight="700">
            {count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function OrdersScreen() {
  const [search, setSearch] = useState("");
  const [filterKey, setFilterKey] = useState("ALL");
  const [actionError, setActionError] = useState("");
  const menu = useActionMenu();
  const ordersQuery = useInfiniteOrders();
  const actions = useOrderActions({ onError: setActionError });
  const { mutate: deleteOrderMutation } = useDeleteOrder();
  const { fetchNextPage, hasNextPage, isFetchingNextPage, refetch } = ordersQuery;
  useRefreshOnFocus(refetch);

  const rawById = useMemo(
    () => new Map((ordersQuery.data ?? []).map((order) => [String(order.id), order])),
    [ordersQuery.data],
  );
  const orders = useMemo(() => (ordersQuery.data ?? []).map(toOrderCard), [ordersQuery.data]);

  const counts = useMemo(() => {
    const result = { ALL: orders.length };
    orders.forEach((order) => {
      result[order.statusCode] = (result[order.statusCode] ?? 0) + 1;
    });
    return result;
  }, [orders]);

  const visibleOrders = useMemo(() => {
    const filter = ORDER_FILTERS.find((item) => item.key === filterKey);
    const text = search.toLowerCase();
    return orders.filter(
      (order) =>
        `${order.id} ${order.client} ${order.device}`.toLowerCase().includes(text) &&
        (!filter?.statuses || filter.statuses.includes(order.statusCode)),
    );
  }, [filterKey, orders, search]);

  const runAction = useCallback(
    (key, raw) => {
      setActionError("");
      actions.run(key, raw);
    },
    [actions],
  );

  const confirmDelete = useCallback(
    (order) => {
      Alert.alert(`Excluir OS #${order.id}?`, `A ordem de ${order.client} será removida.`, [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Excluir",
          style: "destructive",
          onPress: () => {
            setActionError("");
            deleteOrderMutation(order.id, { onError: (err) => setActionError(getErrorMessage(err)) });
          },
        },
      ]);
    },
    [deleteOrderMutation],
  );

  const { show } = menu;
  const openOrderActions = useCallback(
    (order) => {
      const raw = rawById.get(order.id);
      show({
        title: `OS #${order.id}`,
        message: `${order.client} · ${order.status}`,
        options: [
          ...nextActions(raw).map((action) => ({ label: action.label, onPress: () => runAction(action.key, raw) })),
          { label: "Imprimir etiqueta com QR", onPress: () => runAction("printLabel", raw) },
          { label: "Excluir", destructive: true, onPress: () => confirmDelete(order) },
          { label: "Cancelar", cancel: true },
        ],
      });
    },
    [confirmDelete, rawById, runAction, show],
  );

  const openOrder = useCallback((order) => router.push(`/orders/${order.id}`), []);

  const renderItem = useCallback(
    ({ item }) => (
      <OrderCard
        onAction={runAction}
        onDelete={confirmDelete}
        onLongPress={openOrderActions}
        onPress={openOrder}
        order={item}
        raw={rawById.get(item.id)}
      />
    ),
    [confirmDelete, openOrder, openOrderActions, rawById, runAction],
  );

  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const showList = !ordersQuery.isPending && !ordersQuery.isError;

  return (
    <View style={styles.screen}>
      <FlatList
        ListEmptyComponent={
          <StateView
            error={ordersQuery.isError ? getErrorMessage(ordersQuery.error) : null}
            icon="wrench"
            loading={ordersQuery.isPending}
            loadingText="Carregando ordens..."
            message={search ? "Tente buscar por outro nome ou número." : "Toque em “Nova O.S.” para começar."}
            onRetry={refetch}
            title="Nenhuma ordem encontrada"
          />
        }
        ListFooterComponent={
          isFetchingNextPage ? <ActivityIndicator color={colors.orange} style={styles.footer} /> : null
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <SearchField onChangeText={setSearch} placeholder="Buscar por OS, cliente ou aparelho" value={search} />
            <ScrollView
              contentContainerStyle={styles.chips}
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipsScroll}
            >
              {ORDER_FILTERS.map((filter) => (
                <FilterChip
                  count={counts[filter.key] ?? 0}
                  key={filter.key}
                  label={filter.label}
                  onPress={() => {
                    haptics.selection();
                    setFilterKey(filter.key);
                  }}
                  selected={filterKey === filter.key}
                />
              ))}
            </ScrollView>
            {actionError ? <Banner message={actionError} tone="danger" /> : null}
          </View>
        }
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        data={showList ? visibleOrders : []}
        keyExtractor={(order) => order.id}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        renderItem={renderItem}
      />
      <GlassFab
        actions={[
          {
            label: "Nova O.S.",
            description: "Registrar um aparelho que chegou",
            icon: "plus",
            onPress: () => router.push("/orders/new"),
            testID: "orders-new",
          },
          {
            label: "Ler etiqueta (QR)",
            description: "Abrir a OS pelo QR do aparelho",
            icon: { sf: "qrcode.viewfinder", feather: "maximize" },
            onPress: () => router.push("/orders/scan"),
            testID: "orders-scan",
          },
        ]}
        label="Nova O.S."
        testID="orders-fab"
      />
      <ActionMenuSheet config={menu.config} onClose={menu.close} />
      <ActionMenuSheet config={actions.menu.config} onClose={actions.menu.close} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.background, flex: 1 },
  content: { paddingBottom: 140, paddingHorizontal: 20, paddingTop: 8 },
  header: { gap: 12, marginBottom: 16 },
  footer: { marginVertical: 16 },
  chipsScroll: { marginHorizontal: -20 },
  chips: { gap: 8, paddingHorizontal: 20 },
  chip: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  chipSelected: { backgroundColor: colors.orange, borderColor: colors.orange },
  count: { backgroundColor: colors.surfaceMuted, borderRadius: 10, minWidth: 22, paddingHorizontal: 6 },
  countSelected: { backgroundColor: "rgba(255,255,255,0.25)" },
  countTextSelected: { color: "#ffffff", textAlign: "center" },
  pressed: { opacity: 0.75 },
});
