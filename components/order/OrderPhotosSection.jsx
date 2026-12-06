import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import Icon from "../ui/Icon";
import Text from "../ui/Text";
import { FormSection } from "../ui/FormRows";
import { MAX_ORDER_PHOTOS } from "../../hooks/queries/useOrderPhotos";
import { colors, radius } from "../../theme";

const KIND_LABEL = { LABEL: "Etiqueta", DEVICE: "Aparelho", DAMAGE: "Dano" };

function Thumb({ photo, onPress, onLongPress }) {
  return (
    <Pressable
      accessibilityHint="Segure para remover"
      accessibilityLabel={`Foto: ${KIND_LABEL[photo.kind] ?? "Aparelho"}`}
      delayLongPress={350}
      onLongPress={() => onLongPress?.(photo)}
      onPress={() => onPress?.(photo)}
      style={({ pressed }) => [styles.thumb, pressed && styles.pressed]}
    >
      <Image
        cachePolicy="memory-disk"
        contentFit="cover"
        source={{ uri: photo.url ?? photo.uri }}
        style={styles.image}
        transition={150}
      />
      <View style={styles.tag}>
        <Text style={styles.tagText} variant="footnote" weight="700">
          {KIND_LABEL[photo.kind] ?? "Aparelho"}
        </Text>
      </View>
      {photo.pending ? (
        <View style={styles.pending}>
          <ActivityIndicator color="#ffffff" />
        </View>
      ) : null}
    </Pressable>
  );
}

export default function OrderPhotosSection({ photos = [], onAdd, onOpen, onRemove, loading }) {
  const canAdd = photos.length < MAX_ORDER_PHOTOS;
  return (
    <FormSection
      footer="Registre o estado do aparelho na entrada. Protege você e o cliente."
      title={`Fotos do aparelho · ${photos.length}/${MAX_ORDER_PHOTOS}`}
    >
      <View style={styles.grid}>
        {photos.map((photo) => (
          <Thumb key={photo.id ?? photo.uri} onLongPress={onRemove} onPress={onOpen} photo={photo} />
        ))}
        {canAdd ? (
          <Pressable
            accessibilityLabel="Adicionar foto do aparelho"
            accessibilityRole="button"
            onPress={onAdd}
            style={({ pressed }) => [styles.thumb, styles.add, pressed && styles.pressed]}
            testID="order-add-photo"
          >
            {loading ? (
              <ActivityIndicator color={colors.orange} />
            ) : (
              <>
                <Icon color={colors.orange} name="camera" size={24} />
                <Text tone="accent" variant="footnote" weight="700">
                  Adicionar
                </Text>
              </>
            )}
          </Pressable>
        ) : null}
      </View>
    </FormSection>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 12 },
  thumb: {
    alignItems: "center",
    borderRadius: radius.control,
    height: 96,
    justifyContent: "center",
    overflow: "hidden",
    width: 96,
  },
  image: { ...StyleSheet.absoluteFillObject },
  tag: {
    backgroundColor: "rgba(9,37,66,0.72)",
    borderRadius: 8,
    bottom: 6,
    left: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    position: "absolute",
  },
  tagText: { color: "#ffffff", fontSize: 11 },
  pending: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    backgroundColor: "rgba(9,37,66,0.4)",
    justifyContent: "center",
  },
  add: {
    backgroundColor: colors.orangeSoft,
    borderColor: colors.orange,
    borderStyle: "dashed",
    borderWidth: 1.5,
    gap: 4,
  },
  pressed: { opacity: 0.75 },
});
