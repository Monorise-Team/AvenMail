import { formatSize, previewType, type DraftAttachment, type MailFile } from "@aven/client/display";
import { MAX_ATTACHMENTS_BYTES } from "@aven/contracts";
import { getDocumentAsync } from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  type ImagePickerAsset,
  type ImagePickerOptions,
} from "expo-image-picker";

/*
 * Pliki z poczty na telefonie (ADR-0124). Na dysku leży tylko kopia otwartego załącznika, bo systemowy podgląd czyta
 * z pliku; znika przy następnym otwarciu, starcie aplikacji i wylogowaniu. Dodawane pliki są w pamięci, a kopie,
 * które robi system przy wybieraniu, usuwamy od razu po odczycie.
 */

const OPENED = "opened-attachments";
/** Miejsca, w których biblioteki Expo zostawiają kopie wybranych plików, także po przerwanym wybieraniu. */
const PICKED = ["DocumentPicker", "ImagePicker", "ImageManipulator"];

/** Dłuższy bok zdjęcia w pikselach; oryginał z telefonu waży kilka razy więcej, a na ekranie wygląda tak samo. */
const PHOTO_SIDE = 2048;

function removeFolder(name: string): void {
  const folder = new Directory(Paths.cache, name);
  if (folder.exists) folder.delete();
}

/** Usuwa z telefonu wszystkie kopie plików z poczty. Czego nie da się usunąć teraz, zniknie przy następnym starcie. */
export function clearFiles(): void {
  for (const name of [OPENED, ...PICKED]) {
    try {
      removeFolder(name);
    } catch {
      // Zajęty plik nie może zatrzymać startu aplikacji ani wylogowania
    }
  }
}

/** Znaki, których nie przyjmuje system plików albo które zmieniają znaczenie adresu pliku. */
const UNSAFE_CHARACTERS = /[\p{Cc}\p{Cf}/\\:*?"<>|#%]/gu;

/** Nazwa kopii na dysku; z długiej zostaje koniec, bo ma rozszerzenie, po którym telefon dobiera podgląd. */
const fileName = (name: string): string => [...name.replace(UNSAFE_CHARACTERS, "_")].slice(-80).join("");

/** Pokazuje plik w podglądzie telefonu (iPhone) albo w wybranej aplikacji (Android). */
export async function openFile({ name, contentType }: MailFile, content: ArrayBuffer): Promise<"opened" | "no-app"> {
  removeFolder(OPENED);
  const folder = new Directory(Paths.cache, OPENED);
  folder.create();
  const file = new File(folder, fileName(name));
  file.create();
  file.write(new Uint8Array(content));
  // Rozszerzenie jest pewniejsze niż typ od nadawcy, bo wiele programów wysyła PDF jako `application/octet-stream`
  const options = { mimeType: file.type || contentType || "application/octet-stream" };
  if (!(await file.canPreview(options))) return "no-app";
  await file.preview(options);
  return "opened";
}

/** Zdjęcie jako adres `data:`, bo miniatura nie może zostawiać kopii na dysku telefonu. */
export function pictureUri(file: MailFile, content: ArrayBuffer): string {
  let binary = "";
  // Po kawałku, bo `fromCharCode` nie przyjmie naraz milionów znaków. `apply` jest w Hermes 10 razy szybsze niż `...`
  for (let start = 0; start < content.byteLength; start += 8192) {
    const part = new Uint8Array(content, start, Math.min(8192, content.byteLength - start));
    binary += String.fromCharCode.apply(null, part as unknown as number[]);
  }
  return `data:${previewType(file)};base64,${btoa(binary)}`;
}

/** Nowe pliki do wiadomości i te, których nie da się wysłać, bo same przekraczają limit. */
export interface PickedFiles {
  attachments: DraftAttachment[];
  tooLarge: string[];
}

/** Buduje obiekt pliku w pamięci w kształcie oczekiwanym przez formularz Expo (`Blob` z React Native nie powstanie z bajtów). */
export function memoryFile(content: Uint8Array, name: string, type: string): Blob {
  return { name, type, size: content.length, bytes: () => Promise.resolve(content) } as unknown as Blob;
}

/** Czyta wybrany plik do pamięci i usuwa jego kopię. */
async function takeFile(uri: string, name: string, type: string): Promise<DraftAttachment> {
  const file = new File(uri);
  try {
    const content = await file.bytes();
    return { name, size: content.length, file: memoryFile(content, name, type) };
  } finally {
    if (file.exists) file.delete();
  }
}

/** Dowolne pliki z telefonu i z podłączonych dysków, np. z iCloud albo Dysku Google. */
export async function pickFiles(): Promise<PickedFiles> {
  const { assets } = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  const picked: PickedFiles = { attachments: [], tooLarge: [] };
  for (const { uri, name, size, mimeType } of assets ?? []) {
    if ((size ?? new File(uri).size) > MAX_ATTACHMENTS_BYTES) picked.tooLarge.push(name);
    else picked.attachments.push(await takeFile(uri, name, mimeType ?? "application/octet-stream"));
  }
  if (picked.tooLarge.length) removeFolder("DocumentPicker");
  return picked;
}

/** Zdjęcie zapisane od nowa jako mniejszy JPEG: otworzy się wszędzie i nie zdradza miejsca zrobienia. */
async function takePhoto({ uri, width, height }: ImagePickerAsset, name: string): Promise<DraftAttachment> {
  const image = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > PHOTO_SIDE) {
    image.resize(width > height ? { width: PHOTO_SIDE } : { height: PHOTO_SIDE });
  }
  const rendered = await image.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  return takeFile(saved.uri, name, "image/jpeg");
}

const PHOTOS: ImagePickerOptions = { mediaTypes: "images", quality: 1, exif: false };

async function takePhotos(assets: readonly ImagePickerAsset[]): Promise<PickedFiles> {
  try {
    const attachments: DraftAttachment[] = [];
    for (const asset of assets) {
      const name = asset.fileName?.replace(/\.[^.]*$/, "") || `Zdjęcie ${attachments.length + 1}`;
      attachments.push(await takePhoto(asset, `${name}.jpg`));
    }
    return { attachments, tooLarge: [] };
  } finally {
    removeFolder("ImagePicker");
  }
}

/** Zdjęcia z galerii. Wybiera je ekran systemu, więc aplikacja nie prosi o dostęp do całej galerii. */
export async function pickPhotos(): Promise<PickedFiles> {
  const { assets } = await launchImageLibraryAsync({ ...PHOTOS, allowsMultipleSelection: true });
  return takePhotos(assets ?? []);
}

/** Zdjęcie z aparatu; `null`, gdy osoba nie zgodziła się na aparat. */
export async function makePhoto(): Promise<PickedFiles | null> {
  if (!(await requestCameraPermissionsAsync()).granted) return null;
  const { assets } = await launchCameraAsync(PHOTOS);
  return takePhotos(assets ?? []);
}

export const tooLargeMessage = (names: readonly string[]): string =>
  `${names.map((name) => `„${name}”`).join(", ")}: załączniki mogą mieć razem najwyżej ${formatSize(MAX_ATTACHMENTS_BYTES)}.`;
