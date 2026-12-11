import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";

const bucket = "pitchside-media";
export const mediaBatchSize = 12;
export type MediaKind = "crest" | "player" | "match";
export type MediaItem = { path: string; updated_at: string };

export function useMedia(
  tournament: string,
  kind: MediaKind,
  entity?: string,
  live = false,
) {
  return useQuery({
    queryKey: ["media", tournament, kind, entity ?? null],
    enabled: Boolean(supabase && tournament && (entity || kind === "crest")),
    staleTime: 60_000,
    refetchInterval: live ? 15_000 : false,
    queryFn: async () => {
      const { data, error } = await supabase!.rpc("read_pitchside_media", {
        p_tournament: tournament,
        p_kind: kind,
        p_entity: entity ?? null,
      });
      if (error) throw new Error(error.message);
      return data as MediaItem[];
    },
  });
}

export function useTeamPortraits(tournament: string, team: string) {
  return useQuery({
    queryKey: ["media", tournament, "player", "team", team],
    enabled: Boolean(supabase && tournament && team),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase!.rpc("read_team_portraits", {
        p_tournament: tournament,
        p_team: team,
      });
      if (error) throw Error(error.message);
      return data as (MediaItem & { player_id: string })[];
    },
  });
}

export function mediaUrl(item: MediaItem) {
  const url = supabase!.storage.from(bucket).getPublicUrl(item.path)
    .data.publicUrl;
  return `${url}?v=${encodeURIComponent(item.updated_at)}`;
}

export async function prepareImage(
  file: File,
  kind: MediaKind,
  maxDimension = kind === "match" ? 1600 : 512,
): Promise<Blob> {
  if (!file.size || file.size > 20 * 1024 * 1024)
    throw new Error("Choose an image under 20 MB.");
  if (
    file.type &&
    !/^image\/(jpeg|png|webp|heic|heif|avif|gif|bmp|tiff)$/i.test(file.type)
  )
    throw new Error("Choose a JPEG, PNG, or another supported photo format.");
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = objectUrl;
    await image.decode().catch(() => {
      throw new Error(
        "This phone could not read the photo. Try a JPEG or PNG copy.",
      );
    });
    const longest = Math.max(image.naturalHeight, image.naturalWidth);
    if (!longest) throw new Error("This image has no usable pixels.");
    const scale = Math.min(1, maxDimension / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Image resizing is unavailable on this device.");
    const type = kind === "crest" ? "image/png" : "image/jpeg";
    if (type === "image/jpeg") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.type !== type || blob.size > 4 * 1024 * 1024)
            reject(
              new Error(
                "The resized image could not be saved. Try a smaller photo.",
              ),
            );
          else resolve(blob);
        },
        type,
        0.84,
      );
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadMedia(
  tournament: string,
  kind: MediaKind,
  entity: string,
  file: File,
) {
  if (!supabase) throw new Error("Connect to Pitchside to upload images.");
  const image = await prepareImage(file, kind);
  const name =
    kind === "crest"
      ? "crest.png"
      : kind === "player"
        ? "photo.jpg"
        : `${crypto.randomUUID()}.jpg`;
  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(`${tournament}/${kind}/${entity}/${name}`, image, {
      upsert: kind !== "match",
      contentType: image.type,
      cacheControl: "60",
    });
  if (error) throw new Error(error.message);
  return data.path;
}

export async function removeMedia(path: string) {
  if (!supabase) throw new Error("Connect to Pitchside to remove images.");
  const { data, error } = await supabase.storage.from(bucket).remove([path]);
  if (error) throw new Error(error.message);
  if (!data?.length)
    throw new Error("The image could not be removed. Refresh and try again.");
}
