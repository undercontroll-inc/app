import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { orderPhotoService } from "../../services/OrderPhotoService";
import { normalizeError } from "../../providers/apiError";
import { deleteRecordingFile } from "../../services/TranscriptionService";
import { queryKeys } from "./keys";

export const MAX_ORDER_PHOTOS = 6;

export function useOrderPhotos(orderId, { enabled = true } = {}) {
  return useQuery({
    queryKey: queryKeys.orders.photos(orderId),
    queryFn: ({ signal }) => orderPhotoService.list(orderId, { signal }),
    enabled: enabled && orderId != null,
    staleTime: 60 * 1000,
  });
}

export async function uploadOrderPhotos(orderId, photos, { onProgress } = {}) {
  const failed = [];
  let done = 0;
  for (const photo of photos) {
    try {
      await orderPhotoService.upload(orderId, photo);
      deleteRecordingFile(photo.uri);
    } catch {
      failed.push(photo);
    }
    done += 1;
    onProgress?.(done, photos.length);
  }
  return failed;
}

export function useUploadOrderPhoto(orderId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (photo) => {
      try {
        const created = await orderPhotoService.upload(orderId, photo);
        deleteRecordingFile(photo.uri);
        return created;
      } catch (error) {
        throw normalizeError(error);
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.orders.photos(orderId) }),
  });
}

export function useDeleteOrderPhoto(orderId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (photoId) => orderPhotoService.remove(orderId, photoId),
    onMutate: async (photoId) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.orders.photos(orderId) });
      const previous = queryClient.getQueryData(queryKeys.orders.photos(orderId));
      queryClient.setQueryData(queryKeys.orders.photos(orderId), (list = []) =>
        list.filter((photo) => photo.id !== photoId),
      );
      return { previous };
    },
    onError: (_error, _id, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.orders.photos(orderId), context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.orders.photos(orderId) }),
  });
}
