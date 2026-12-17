chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (request?.type !== "ARCHIVIST_GEMINI_IMAGE" || sender.origin !== "https://gemini.google.com") return;
  if (typeof request.url !== "string" || !request.url.startsWith("https://lh3.googleusercontent.com/")) return;
  void readImage(request.url).then(respond, () => respond(null));
  return true;
});

async function readImage(url: string): Promise<string> {
  const response = await fetch(url, {
    credentials: "include",
    signal: AbortSignal.timeout(15000)
  });
  const mime = response.headers.get("content-type")?.split(";")[0] ?? "";
  if (!response.ok || !response.body || !/^image\/(png|jpeg|webp|gif|avif)$/i.test(mime)) {
    await response.body?.cancel();
    throw new Error("Image inaccessible");
  }
  // Leave room for base64 expansion in the extension message.
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 32 * 1024 * 1024) {
      await reader.cancel();
      throw new Error("Image trop volumineuse");
    }
    chunks.push(value);
  }
  if (!size) throw new Error("Image vide");
  return new Promise((resolve, reject) => {
    const encoder = new FileReader();
    encoder.onload = () => resolve(String(encoder.result));
    encoder.onerror = () => reject(encoder.error);
    encoder.readAsDataURL(new Blob(chunks, { type: mime }));
  });
}
