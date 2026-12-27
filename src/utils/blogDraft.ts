// Older album imports did not set draft. Keep them private until reviewed.
export const albumReviewPrompt = "在这里输入专辑简评...";

export function isBlogDraft(data: { draft?: unknown; description?: unknown }) {
  return data.draft === true ||
    (typeof data.description === "string" && data.description.trim() === albumReviewPrompt);
}
