import { ImageManipulator, SaveFormat } from "expo-image-manipulator";

const MAX_EDGE = 2400;
const JPEG_QUALITY = 0.8;

export async function toUploadableJpeg(asset, { prefix = "nota", maxEdge = MAX_EDGE } = {}) {
  const context = ImageManipulator.manipulate(asset.uri);
  const width = asset.width ?? 0;
  const height = asset.height ?? 0;
  if (Math.max(width, height) > maxEdge) {
    context.resize(width >= height ? { width: maxEdge } : { height: maxEdge });
  }
  const image = await context.renderAsync();
  const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
  return {
    uri: result.uri,
    name: `${prefix}-${Date.now()}.jpg`,
    mimeType: "image/jpeg",
    isImage: true,
  };
}
