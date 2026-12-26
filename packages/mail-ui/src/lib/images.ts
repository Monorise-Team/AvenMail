/** Obraz do wstawienia w treść wiadomości. */
export interface EmbeddedImage {
  src: string;
  alt: string;
  width: number;
}

/** Typy, które pokazuje każdy program pocztowy. */
export const EMBEDDED_TYPES = ["image/png", "image/jpeg", "image/gif"];
/** Mniejsze obrazy zostają takie, jakie są; większe przerabiamy, żeby nie zapychały skrzynki odbiorcy. */
const KEPT_BYTES = 300 * 1024;
const LONGEST_SIDE = 1600;
/** Szerokość w wiadomości; część programów nie zmniejsza obrazów sama. */
const SHOWN_WIDTH = 600;

/** Schowek nazywa każdy obraz „image.png”, a opis czytają programy bez obrazów i czytniki ekranu. */
const describe = (name: string): string => {
  const title = name.replace(/\.[a-z0-9]+$/i, "");
  return !title || title === "image" ? "Obraz" : title;
};

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("Nie udało się odczytać obrazu"));
    reader.readAsDataURL(blob);
  });

const encode = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));

/** Zmniejsza obraz; zrzut ekranu zostaje w PNG, dopóki nie jest za ciężki, bo JPEG rozmywa w nim tekst. */
async function shrink(bitmap: ImageBitmap, type: string): Promise<Blob | null> {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (type === "image/png") {
    const png = await encode(canvas, "image/png");
    if (png && png.size <= KEPT_BYTES * 2) return png;
    // JPEG nie ma przezroczystości, a czarne tło pod logo wyglądałoby źle
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return encode(canvas, "image/jpeg");
}

/** Przygotowuje obraz do treści; `null`, gdy przeglądarka nie umie go odczytać (np. HEIC w Chrome). */
export async function embeddedImage(file: File): Promise<EmbeddedImage | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  try {
    const keep = EMBEDDED_TYPES.includes(file.type) && (file.size <= KEPT_BYTES || file.type === "image/gif");
    const blob = keep ? file : await shrink(bitmap, file.type);
    if (!blob) return null;
    return {
      src: await dataUrl(blob),
      alt: describe(file.name),
      width: Math.min(bitmap.width, SHOWN_WIDTH),
    };
  } finally {
    bitmap.close();
  }
}
