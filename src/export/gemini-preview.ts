export async function capturePreview(url: string, conversationUrl: string) {
  function checkTab() {
    if (document.hidden || location.href !== conversationUrl) throw new Error("Gardez Gemini au premier plan.");
  }
  checkTab();
  const image = Array.from(document.images).find(img => img.currentSrc === url && img.naturalWidth) ?? new Image();
  if (!image.naturalWidth) {
    image.src = url;
    await Promise.race([image.decode(), new Promise(resolve => setTimeout(resolve, 6000))]);
  }
  checkTab();
  if (!image.naturalWidth) throw new Error("Aperçu indisponible");
  const width = innerWidth;
  const height = innerHeight;
  const scale = Math.min(1, (width - 64) / image.naturalWidth, (height - 64) / image.naturalHeight);
  if (scale <= 0) throw new Error("Fenêtre trop petite");
  const w = Math.max(1, Math.floor(image.naturalWidth * scale));
  const h = Math.max(1, Math.floor(image.naturalHeight * scale));
  const x = Math.floor((width - w) / 2);
  const y = Math.floor((height - h) / 2);
  const dialog = document.createElement("dialog");
  dialog.style.cssText = "all:initial;position:fixed;inset:0;width:100vw;height:100vh;background:white;overflow:hidden";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.style.cssText = "all:initial;display:block;width:100vw;height:100vh";
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, x, y, w, h);
  const color = Array.from(crypto.getRandomValues(new Uint8Array(3)));
  context.fillStyle = "rgb(" + color.join(",") + ")";
  context.fillRect(0, 0, 20, 20);
  context.fillRect(width - 20, height - 20, 20, 20);
  dialog.append(canvas);
  document.body.append(dialog);
  try {
    dialog.showModal();
    await new Promise(resolve => setTimeout(resolve, 600));
    checkTab();
    if (!dialog.open || width !== innerWidth || height !== innerHeight) throw new Error("Affichage interrompu");
    return await chrome.runtime.sendMessage({ type: "ARCHIVIST_PREVIEW", width, height, x, y, w, h, color });
  } finally {
    dialog.close();
    dialog.remove();
  }
}
