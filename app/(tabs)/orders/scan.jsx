import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Linking, StyleSheet, View } from "react-native";
import { router, Stack } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Banner from "../../../components/ui/Banner";
import Button from "../../../components/ui/Button";
import { headerButtonOptions } from "../../../components/ui/headerItems";
import Icon from "../../../components/ui/Icon";
import StateView from "../../../components/ui/StateView";
import Text from "../../../components/ui/Text";
import { useOrderLookup } from "../../../hooks/queries/useOrders";
import { haptics } from "../../../utils/haptics";
import { parseTrackingToken } from "../../../utils/tracking";
import { colors } from "../../../theme";

const FRAME = 260;

export default function ScanLabelScreen() {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [message, setMessage] = useState("");
  const lookup = useOrderLookup();
  const handled = useRef(false);

  const onScanned = useCallback(
    async ({ data }) => {
      if (handled.current || lookup.isPending) return;
      const token = parseTrackingToken(data);
      if (!token) {
        haptics.warning();
        setMessage("Esta etiqueta não é de uma OS da Pelluci.");
        return;
      }
      handled.current = true;
      try {
        const result = await lookup.mutateAsync(token);
        haptics.success();
        router.replace(`/orders/${result.id}`);
      } catch (error) {
        haptics.error();
        handled.current = false;
        setMessage(error?.status === 404 ? "Não encontramos a OS desta etiqueta." : "Não foi possível abrir a OS.");
      }
    },
    [lookup],
  );

  const header = (
    <Stack.Screen
      options={{ title: "Ler etiqueta", ...headerButtonOptions({ label: "Fechar", onPress: () => router.back() }) }}
    />
  );

  if (!permission) {
    return (
      <View style={styles.center}>
        {header}
        <ActivityIndicator color={colors.orange} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.center}>
        {header}
        <StateView icon="camera" message="Precisamos da câmera para ler o QR da etiqueta." title="Permitir câmera" />
        <Button
          label={permission.canAskAgain ? "Permitir câmera" : "Abrir Ajustes"}
          onPress={permission.canAskAgain ? requestPermission : () => Linking.openSettings()}
          style={styles.permissionButton}
        />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {header}
      <CameraView
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        facing="back"
        onBarcodeScanned={onScanned}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={styles.overlay}>
        <View style={styles.frame}>
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
          {lookup.isPending ? <ActivityIndicator color="#ffffff" size="large" /> : null}
        </View>
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + 24 }]}>
        {message ? <Banner message={message} tone="warning" /> : null}
        <View style={styles.hint}>
          <Icon color="#ffffff" sf="qrcode.viewfinder" feather="maximize" size={22} />
          <Text align="center" tone="inverse" variant="callout" weight="600">
            Aponte para o QR da etiqueta do aparelho
          </Text>
        </View>
      </View>
    </View>
  );
}

const CORNER = 34;

const styles = StyleSheet.create({
  screen: { backgroundColor: "#000000", flex: 1 },
  center: { backgroundColor: colors.background, flex: 1, justifyContent: "center", padding: 24 },
  permissionButton: { marginTop: 8 },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  frame: { alignItems: "center", height: FRAME, justifyContent: "center", width: FRAME },
  corner: { borderColor: colors.orange, height: CORNER, position: "absolute", width: CORNER },
  tl: { borderLeftWidth: 5, borderTopLeftRadius: 18, borderTopWidth: 5, left: 0, top: 0 },
  tr: { borderRightWidth: 5, borderTopRightRadius: 18, borderTopWidth: 5, right: 0, top: 0 },
  bl: { borderBottomLeftRadius: 18, borderBottomWidth: 5, borderLeftWidth: 5, bottom: 0, left: 0 },
  br: { borderBottomRightRadius: 18, borderBottomWidth: 5, borderRightWidth: 5, bottom: 0, right: 0 },
  bottom: { bottom: 0, gap: 12, left: 0, paddingHorizontal: 20, position: "absolute", right: 0 },
  hint: {
    alignItems: "center",
    backgroundColor: "rgba(9,37,66,0.75)",
    borderRadius: 16,
    flexDirection: "row",
    gap: 10,
    justifyContent: "center",
    padding: 14,
  },
});
