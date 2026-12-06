import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useComponents } from "../hooks/queries/useComponents";
import { useCustomers } from "../hooks/queries/useCustomers";
import { queryKeys } from "../hooks/queries/keys";
import { useLabelReading, useOrder, useOrderDemands, useSaveOrder } from "../hooks/queries/useOrders";
import {
  MAX_ORDER_PHOTOS,
  uploadOrderPhotos,
  useDeleteOrderPhoto,
  useOrderPhotos,
  useUploadOrderPhoto,
} from "../hooks/queries/useOrderPhotos";
import useOrderActions from "../hooks/useOrderActions";
import usePhotoCapture from "../hooks/usePhotoCapture";
import useOrderForm from "../hooks/useOrderForm";
import useVoiceNote from "../hooks/useVoiceNote";
import { getErrorMessage } from "../providers/api";
import { orderService } from "../services/OrderService";
import { haptics } from "../utils/haptics";
import { displayContact, matchesClient, matchesComponent, voltageToForm } from "../utils/orderForm";
import { formatCurrency, formatUserName } from "../utils/orders";
import SearchSheet from "./SearchSheet";
import Button from "./ui/Button";
import FormScreen from "./ui/FormScreen";
import StepIndicator from "./ui/StepIndicator";
import { ActionMenuSheet, useActionMenu } from "./ActionMenu";
import HeaderIconButton from "./chat/HeaderIconButton";
import NextStepCard from "./order/NextStepCard";
import OrderPhotosSection from "./order/OrderPhotosSection";
import PhotoViewer from "./order/PhotoViewer";
import StatusTimeline from "./order/StatusTimeline";
import Text from "./ui/Text";
import { colors, shadowStrong } from "../theme";
import OrderCustomerSection from "./order/OrderCustomerSection";
import OrderDevicesSection from "./order/OrderDevicesSection";
import OrderNotesSection from "./order/OrderNotesSection";
import OrderPartsSection from "./order/OrderPartsSection";
import OrderTotals from "./order/OrderTotals";

const STEPS = ["Cliente e aparelho", "Observações", "Orçamento"];
const STEP_COUNT = STEPS.length;

const VOICE_PATCH_KEYS = {
  customer: "customerDescription",
  technical: "technicalDescription",
};

export default function OrderForm({ edit, orderId }) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [clientSheetOpen, setClientSheetOpen] = useState(false);
  const [clientQuery, setClientQuery] = useState("");
  const [partSheetOpen, setPartSheetOpen] = useState(false);
  const [partQuery, setPartQuery] = useState("");
  const customersQuery = useCustomers();
  const componentsQuery = useComponents();
  const orderQuery = useOrder(orderId, { enabled: !!edit });
  const demandsQuery = useOrderDemands(orderId, { enabled: !!edit });
  const saveOrder = useSaveOrder();
  const photosQuery = useOrderPhotos(orderId, { enabled: !!edit });
  const uploadPhoto = useUploadOrderPhoto(orderId);
  const deletePhoto = useDeleteOrderPhoto(orderId);
  const labelReading = useLabelReading();
  const capturePhoto = usePhotoCapture();
  const actions = useOrderActions({ onError: setFeedback });
  const photoMenu = useActionMenu();
  const [pendingPhotos, setPendingPhotos] = useState([]);
  const [uploadingPhotos, setUploadingPhotos] = useState([]);
  const [readingKey, setReadingKey] = useState(null);
  const [viewing, setViewing] = useState(null);
  const orderForm = useOrderForm({ edit: !!edit, order: orderQuery.data, demands: demandsQuery.data });
  const { form, totals, setField } = orderForm;

  const persistVoiceNote = useCallback(
    async (field, value) => {
      await orderService.update(orderId, { [VOICE_PATCH_KEYS[field]]: value });
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
    },
    [orderId, queryClient],
  );

  const voice = useVoiceNote({
    onApply: orderForm.applyVoiceText,
    persist: edit && orderId ? persistVoiceNote : undefined,
    onWarning: setFeedback,
  });

  const saving = saveOrder.isPending;
  const loading = !!edit && !orderForm.hydrated && !orderQuery.isError;
  const loadError = edit && orderQuery.isError ? getErrorMessage(orderQuery.error) : "";

  useEffect(() => {
    if (!feedback) return undefined;
    const timeout = setTimeout(() => setFeedback(""), 2500);
    return () => clearTimeout(timeout);
  }, [feedback]);

  const clientResults = useMemo(
    () =>
      (customersQuery.data ?? [])
        .filter((client) => matchesClient(client, clientQuery))
        .slice(0, 20)
        .map((client) => ({
          key: String(client.id),
          title: formatUserName(client),
          meta: `${displayContact(client.cpf, "CPF não informado")} · ${displayContact(client.phone)}`,
          client,
        })),
    [clientQuery, customersQuery.data],
  );

  const partResults = useMemo(
    () =>
      (componentsQuery.data ?? [])
        .filter((component) => matchesComponent(component, partQuery))
        .slice(0, 20)
        .map((component) => ({
          key: String(component.id),
          title: component.item,
          meta: `${formatCurrency(component.price)} · Estoque: ${component.quantity ?? 0}`,
          component,
        })),
    [partQuery, componentsQuery.data],
  );

  function addDevice() {
    orderForm.addDevice();
    setFeedback("Novo aparelho adicionado.");
  }

  function addComponent(item) {
    orderForm.addPart(item.component);
    setPartSheetOpen(false);
    setPartQuery("");
    setFeedback("Peça adicionada ao orçamento.");
  }

  function selectClient(item) {
    setField("client", item.client);
    setClientSheetOpen(false);
    setClientQuery("");
  }

  function handleSave() {
    if (saving) return;
    const error = orderForm.validate();
    if (error) {
      setFeedback(error);
      return;
    }
    saveOrder.mutate(
      { orderId: edit ? orderId : null, payload: orderForm.buildPayload() },
      {
        onSuccess: async (created) => {
          haptics.success();
          if (edit) {
            router.back();
            return;
          }
          if (created?.id && pendingPhotos.length) {
            setFeedback(`Enviando ${pendingPhotos.length} ${pendingPhotos.length === 1 ? "foto" : "fotos"}…`);
            const failed = await uploadOrderPhotos(created.id, pendingPhotos);
            if (failed.length) setFeedback("Algumas fotos não foram enviadas. Adicione de novo na OS.");
          }
          afterCreate(created);
        },
        onError: (err) => {
          haptics.error();
          setFeedback(getErrorMessage(err));
        },
      },
    );
  }

  const order = orderQuery.data;
  const remotePhotos = photosQuery.data ?? [];
  const photos = edit ? [...remotePhotos, ...uploadingPhotos] : pendingPhotos;

  async function addPhoto(kind, source = "camera") {
    if (photos.length >= MAX_ORDER_PHOTOS) return;
    const file = await capturePhoto({ source, prefix: kind.toLowerCase() });
    if (!file) return;
    const photo = { ...file, kind };
    haptics.light();
    if (!edit) {
      setPendingPhotos((current) => [...current, photo]);
      return;
    }
    const local = { ...photo, pending: true };
    setUploadingPhotos((current) => [...current, local]);
    uploadPhoto.mutate(photo, {
      onError: (error) => setFeedback(getErrorMessage(error)),
      onSettled: () => setUploadingPhotos((current) => current.filter((item) => item.uri !== local.uri)),
    });
  }

  function choosePhoto() {
    photoMenu.show({
      title: "Adicionar foto",
      options: [
        { label: "Fotografar o aparelho", onPress: () => addPhoto("DEVICE") },
        { label: "Fotografar um dano ou defeito", onPress: () => addPhoto("DAMAGE") },
        { label: "Escolher da galeria", onPress: () => addPhoto("DEVICE", "library") },
        { label: "Cancelar", cancel: true },
      ],
    });
  }

  function removePhoto(photo) {
    Alert.alert("Remover foto?", "A foto será apagada desta OS.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Remover",
        style: "destructive",
        onPress: () => {
          haptics.medium();
          if (!edit) {
            setPendingPhotos((current) => current.filter((item) => item.uri !== photo.uri));
            return;
          }
          if (photo.id != null) deletePhoto.mutate(photo.id);
        },
      },
    ]);
  }

  async function readLabel(deviceKey) {
    const file = await capturePhoto({ source: "camera", prefix: "etiqueta" });
    if (!file) return;
    setReadingKey(deviceKey);
    try {
      const result = await labelReading.mutateAsync(file);
      const usable = result?.isLabel && Number(result?.confidence ?? 0) >= 0.4;
      if (!usable) {
        haptics.warning();
        Alert.alert(
          "Não consegui ler a etiqueta",
          "Tente de novo com mais luz e a etiqueta inteira na foto, ou preencha os campos.",
        );
        return;
      }
      const fill = {
        appliance: result.type,
        brand: result.brand,
        model: result.model,
        serial: result.serial,
        voltage: result.voltage ? voltageToForm(result.voltage) : undefined,
      };
      Object.entries(fill).forEach(([field, value]) => {
        if (value) orderForm.updateDevice(deviceKey, field, value);
      });
      orderForm.updateDevice(deviceKey, "aiFilled", true);
      haptics.success();
      const labelPhoto = { ...file, kind: "LABEL" };
      if (!edit)
        setPendingPhotos((current) => (current.length < MAX_ORDER_PHOTOS ? [...current, labelPhoto] : current));
      else uploadPhoto.mutate(labelPhoto);
    } catch (error) {
      haptics.error();
      setFeedback(
        error?.code === "LABEL_READING_UNAVAILABLE"
          ? "A leitura automática está indisponível agora. Preencha os campos."
          : getErrorMessage(error),
      );
    } finally {
      setReadingKey(null);
    }
  }

  function afterCreate(created) {
    const createdOrder = {
      ...created,
      id: created?.id,
      user: created?.user ?? form.client,
      appliances: created?.appliances?.length
        ? created.appliances
        : form.devices.map((device) => ({ type: device.appliance, brand: device.brand, model: device.model })),
    };
    const finish = () => router.back();
    if (!createdOrder.id) {
      finish();
      return;
    }
    photoMenu.show({
      title: `OS #${createdOrder.id} criada`,
      message: "Quer identificar o aparelho agora?",
      options: [
        {
          label: "Imprimir etiqueta com QR",
          onPress: async () => {
            await actions.run("printLabel", createdOrder);
            finish();
          },
        },
        {
          label: "Enviar comprovante pelo WhatsApp",
          onPress: async () => {
            await actions.run("shareTracking", createdOrder);
            finish();
          },
        },
        { label: "Agora não", cancel: true, onPress: finish },
      ],
    });
  }

  const headerOptions =
    edit && order
      ? {
          headerRight: () => (
            <HeaderIconButton
              icon="more"
              label="Mais opções"
              onPress={() =>
                photoMenu.show({
                  title: `OS #${order.id}`,
                  options: [
                    { label: "Imprimir etiqueta com QR", onPress: () => actions.run("printLabel", order) },
                    { label: "Enviar link de acompanhamento", onPress: () => actions.run("shareTracking", order) },
                    { label: "Cancelar", cancel: true },
                  ],
                })
              }
            />
          ),
          unstable_headerRightItems: () => [
            {
              type: "menu",
              label: "Mais opções",
              icon: { type: "sfSymbol", name: "ellipsis.circle" },
              tintColor: "#ffffff",
              menu: {
                items: [
                  {
                    type: "action",
                    label: "Imprimir etiqueta com QR",
                    icon: { type: "sfSymbol", name: "qrcode" },
                    onPress: () => actions.run("printLabel", order),
                  },
                  {
                    type: "action",
                    label: "Enviar link de acompanhamento",
                    icon: { type: "sfSymbol", name: "paperplane" },
                    onPress: () => actions.run("shareTracking", order),
                  },
                ],
              },
            },
          ],
        }
      : undefined;

  function onSecondary() {
    if (!edit && step > 0) {
      setStep((current) => current - 1);
      return;
    }
    router.back();
  }

  function onPrimary() {
    if (!edit && step < STEP_COUNT - 1) {
      const error = step === 0 ? orderForm.validate() : "";
      if (error) {
        haptics.warning();
        setFeedback(error);
        return;
      }
      haptics.light();
      setStep((current) => Math.min(current + 1, STEP_COUNT - 1));
      return;
    }
    handleSave();
  }

  const showIntake = edit || step === 0;
  const showNotes = edit || step === 1;
  const showBudget = edit || step === 2;
  const showBack = !edit && step > 0;
  const primaryLabel = saving
    ? "Salvando..."
    : edit
      ? "Salvar alterações"
      : step === STEP_COUNT - 1
        ? "Criar OS"
        : "Continuar";

  return (
    <>
      <FormScreen
        footer={
          <View style={styles.footerRow}>
            {showBack ? <Button label="Voltar" onPress={onSecondary} style={styles.back} variant="secondary" /> : null}
            <Button
              disabled={saving || loading}
              label={primaryLabel}
              loading={saving}
              onPress={onPrimary}
              style={styles.primary}
            />
          </View>
        }
        loadError={loadError}
        loading={loading}
        loadingText="Carregando ordem..."
        onCancel={() => router.back()}
        headerOptions={headerOptions}
        onRetry={orderQuery.refetch}
        title={edit ? `OS #${orderId}` : "Nova ordem"}
      >
        {!edit ? <StepIndicator step={step} steps={STEPS} /> : null}
        {edit && order ? <NextStepCard busy={actions.busy} onAction={actions.run} order={order} /> : null}
        {showIntake ? (
          <>
            <OrderCustomerSection client={form.client} editable={!edit} onSelect={() => setClientSheetOpen(true)} />
            <OrderDevicesSection
              collapsed={orderForm.collapsedDevices}
              devices={form.devices}
              laborTotal={totals.labor}
              onAdd={addDevice}
              onChange={orderForm.updateDevice}
              onRemove={orderForm.removeDevice}
              onReadLabel={readLabel}
              onToggle={orderForm.toggleDevice}
              readingKey={readingKey}
            />
            <OrderPhotosSection
              loading={uploadPhoto.isPending}
              onAdd={choosePhoto}
              onOpen={setViewing}
              onRemove={removePhoto}
              photos={photos}
            />
          </>
        ) : null}
        {showNotes ? (
          <OrderNotesSection note={form.note} onChange={setField} technicalNote={form.technicalNote} voice={voice} />
        ) : null}
        {showBudget ? (
          <>
            <OrderPartsSection
              onAdd={() => setPartSheetOpen(true)}
              onChangeQuantity={orderForm.changePartQuantity}
              onRemove={orderForm.removePart}
              parts={form.parts}
              partsTotal={totals.parts}
            />
            <OrderTotals edit={!!edit} form={form} onChange={setField} totals={totals} />
          </>
        ) : null}
        {edit && order ? <StatusTimeline history={order.statusHistory} /> : null}
      </FormScreen>
      {feedback ? (
        <Animated.View entering={FadeInUp} exiting={FadeOutUp} pointerEvents="none" style={styles.toast}>
          <Text align="center" tone="inverse" variant="subhead" weight="600">
            {feedback}
          </Text>
        </Animated.View>
      ) : null}
      <ActionMenuSheet config={photoMenu.config} onClose={photoMenu.close} />
      <ActionMenuSheet config={actions.menu.config} onClose={actions.menu.close} />
      <PhotoViewer onClose={() => setViewing(null)} photo={viewing} />
      <SearchSheet
        emptyText={customersQuery.isError ? getErrorMessage(customersQuery.error) : "Nenhum cliente encontrado."}
        onChangeQuery={setClientQuery}
        onClose={() => setClientSheetOpen(false)}
        onSelect={selectClient}
        placeholder="Nome, CPF ou telefone"
        query={clientQuery}
        results={clientResults}
        title="Selecionar cliente"
        visible={clientSheetOpen}
      />
      <SearchSheet
        emptyText={componentsQuery.isError ? getErrorMessage(componentsQuery.error) : "Nenhuma peça encontrada."}
        onChangeQuery={setPartQuery}
        onClose={() => {
          setPartSheetOpen(false);
          setPartQuery("");
        }}
        onSelect={addComponent}
        placeholder="Buscar peça"
        query={partQuery}
        results={partResults}
        title="Peças do estoque"
        visible={partSheetOpen}
      />
    </>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: "row", gap: 10 },
  back: { flex: 0.8 },
  primary: { flex: 1.2 },
  toast: {
    ...shadowStrong,
    alignSelf: "center",
    backgroundColor: colors.navy,
    borderRadius: 999,
    left: 24,
    paddingHorizontal: 20,
    paddingVertical: 14,
    position: "absolute",
    right: 24,
    top: 12,
  },
});
