import { Modal, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Icon from "../ui/Icon";

export default function PhotoViewer({ photo, onClose }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={Boolean(photo)}>
      <View style={styles.backdrop}>
        {photo ? (
          <Image contentFit="contain" source={{ uri: photo.url ?? photo.uri }} style={StyleSheet.absoluteFill} />
        ) : null}
        <Pressable
          accessibilityLabel="Fechar foto"
          accessibilityRole="button"
          hitSlop={12}
          onPress={onClose}
          style={[styles.close, { top: insets.top + 12 }]}
        >
          <Icon color="#ffffff" name="close" size={20} weight="bold" />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: "#000000", flex: 1 },
  close: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
    borderRadius: 22,
    height: 44,
    justifyContent: "center",
    position: "absolute",
    right: 16,
    width: 44,
  },
});
