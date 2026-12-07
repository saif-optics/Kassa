// Файлы-доказательства заданий: сжатие фото на телефоне, загрузка в хранилище (bucket task-files), ссылки для просмотра.
// Путь — task/<id задания>/<метка>.<расширение> (только латиница: хранилище не принимает кириллицу в ключе);
// имя файла, как его видел человек, уходит отдельно в tasks_finish / tasks_attach и хранится в task_files.name.
import { client } from "@/lib/source";

export const BUCKET = "task-files";
export const MAX_SIZE = 5 * 1024 * 1024;
export const MAX_FILES = 5;
const OK_TYPES = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
export const ACCEPT = "image/*,application/pdf";
const SIDE = 1600; // длинная сторона фото после сжатия

/** фото → JPEG до 1600 px по длинной стороне; PDF и маленькие картинки — как есть; больше 5 МБ — ошибка */
export async function shrink(f: File): Promise<File> {
  if (f.type === "application/pdf") { if (f.size > MAX_SIZE) throw new Error(`«${f.name}» больше 5 МБ`); return f; }
  if (!f.type.startsWith("image/")) throw new Error(`«${f.name}»: можно фото, скриншот или PDF`);
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height));
    if (k === 1 && f.size <= 1.5 * 1024 * 1024 && OK_TYPES.includes(f.type)) { bmp.close(); return f; }
    const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const ctx = cv.getContext("2d"); if (!ctx) throw new Error("нет canvas");
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close();
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/jpeg", 0.85));
    if (!blob) throw new Error("не сжалось");
    if (blob.size > MAX_SIZE) throw new Error(`«${f.name}» больше 5 МБ`);
    return new File([blob], f.name.replace(/\.[^.]*$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (e) {
    if (e instanceof Error && /5 МБ/.test(e.message)) throw e;
    if (OK_TYPES.includes(f.type) && f.size <= MAX_SIZE) return f; // не прочиталось браузером — отправляем как есть
    throw new Error(`Не удалось прочитать «${f.name}». Сделайте скриншот или фото ещё раз`);
  }
}

const ext = (f: File) => (f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg");

/** сжать и загрузить файлы задания; при ошибке уже загруженные удаляются. Ответ — для tasks_finish / tasks_attach */
export async function uploadFiles(taskId: string, files: File[]): Promise<{ path: string; name: string }[]> {
  if (files.length > MAX_FILES) throw new Error(`Не больше ${MAX_FILES} файлов за раз`);
  const ready = await Promise.all(files.map(shrink)), out: { path: string; name: string }[] = [], st = client().storage.from(BUCKET);
  const stamp = Date.now().toString(36);
  for (let i = 0; i < ready.length; i++) {
    const f = ready[i], path = `task/${taskId}/${stamp}-${i + 1}-${Math.random().toString(36).slice(2, 8)}.${ext(f)}`;
    const r = await st.upload(path, f, { upsert: false, contentType: f.type });
    if (r.error) {
      await removeObjects(out.map((x) => x.path));
      throw new Error(/row-level security|unauthorized|403/i.test(r.error.message) ? "Нет прав прикрепить файл к этому заданию (или уже 10 файлов)" : `Файл не загрузился: ${r.error.message}`);
    }
    out.push({ path, name: files[i].name.slice(0, 200) || f.name });
  }
  return out;
}

/** убрать загруженные объекты (не прикреплённые к заданию или файлы удалённого задания); ошибки молча */
export async function removeObjects(paths: string[]) {
  if (!paths.length) return;
  try { await client().storage.from(BUCKET).remove(paths); } catch { /* останется сиротой — чистит владелец */ }
}

/** подписанная ссылка на 10 минут */
export async function signedUrl(path: string): Promise<string> {
  const r = await client().storage.from(BUCKET).createSignedUrl(path, 600);
  if (r.error || !r.data?.signedUrl) throw new Error("Файл недоступен");
  return r.data.signedUrl;
}

export const isImage = (mime: string) => mime.startsWith("image/");
export const sizeText = (n: number) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1).replace(".", ",") + " МБ" : Math.max(1, Math.round(n / 1024)) + " КБ");
