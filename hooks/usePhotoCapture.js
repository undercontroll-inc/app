import { useCallback } from "react";
import { Alert, Linking } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { toUploadableJpeg } from "../utils/invoicePhoto";

const IMAGE_OPTIONS = { mediaTypes: ["images"], quality: 0.85, allowsEditing: false, exif: false };

export default function usePhotoCapture() {
  return useCallback(async ({ source = "camera", prefix = "foto" } = {}) => {
    try {
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert("Câmera bloqueada", "Permita o acesso à câmera para fotografar o aparelho.", [
            { text: "Agora não", style: "cancel" },
            { text: "Abrir Ajustes", onPress: () => Linking.openSettings() },
          ]);
          return null;
        }
      }
      const result =
        source === "camera"
          ? await ImagePicker.launchCameraAsync(IMAGE_OPTIONS)
          : await ImagePicker.launchImageLibraryAsync(IMAGE_OPTIONS);
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset) return null;
      return await toUploadableJpeg(asset, { prefix, maxEdge: 1600 });
    } catch {
      Alert.alert("Câmera indisponível", "Não foi possível abrir a câmera. Tente escolher da galeria.");
      return null;
    }
  }, []);
}
