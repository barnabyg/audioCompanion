import { pathToFileURL } from "node:url";

export async function readAudioChapters(
  path: string,
  title: string,
  mediaBytes?: number,
): Promise<Chapter[]> {
  const { parseFile } = await import("music-metadata");
  const { format } = await parseFile(path, {
    includeChapters: true,
    duration: true,
  });
  // In MP4 the parser derives each encoded track bitrate from indexed sample
  // sizes. This also bounds an mdat with size zero, which extends to EOF.
  if (
    mediaBytes !== undefined &&
    format.trackInfo?.some(
      (track) =>
        track.duration &&
        track.bitrate &&
        Math.round((track.duration * track.bitrate) / 8) > mediaBytes,
    )
  )
    throw new Error("The audio file is incomplete.");
  const duration = format.containerDuration ?? format.duration;
  if (
    !format.hasAudio ||
    !duration ||
    !Number.isFinite(duration) ||
    duration <= 0
  ) {
    throw new Error("The file has no playable audio duration.");
  }
  const markers = (format.chapters ?? [])
    .map((marker) => ({
      title: marker.title.trim(),
      start: marker.start / (marker.timeScale ?? 1),
    }))
    .filter(
      ({ start }) => Number.isFinite(start) && start >= 0 && start < duration,
    )
    .sort((left, right) => left.start - right.start)
    .filter(
      (marker, index, sorted) => marker.start !== sorted[index - 1]?.start,
    );
  if (markers[0]?.start !== 0) markers.unshift({ title, start: 0 });
  const audioUrl = pathToFileURL(path).href;
  return markers.map((marker, index) => ({
    title: marker.title || `Chapter ${index + 1}`,
    audioUrl,
    start: marker.start,
    fileStart: marker.start,
    end: markers[index + 1]?.start ?? duration,
  }));
}
