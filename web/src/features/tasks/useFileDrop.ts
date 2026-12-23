// Добавление файлов в форму задания: проверка выбора (общая для кнопки, вставки и перетаскивания) и два запасных пути —
// Ctrl/Cmd+V с картинкой и перетаскивание файла на форму.
import { useState, type ClipboardEvent, type DragEvent } from "react";
import { toast } from "sonner";
import { MAX_FILES, isImage } from "./files";

/** добавить файлы к выбранным: не больше MAX_FILES. Тип проверяется здесь для вставки и перетаскивания (у кнопки это делает accept),
 *  размер — при отправке (files.ts, shrink), как и раньше */
export function addFiles(files: File[], extra: File[], onChange: (f: File[]) => void) {
  if (!extra.length) return;
  if (files.length + extra.length > MAX_FILES) toast.error(`Не больше ${MAX_FILES} файлов`);
  onChange([...files, ...extra].slice(0, MAX_FILES));
}
const allowed = (list: File[]) => list.filter((f) => {
  const ok = isImage(f.type) || f.type === "application/pdf";
  if (!ok) toast.error(`«${f.name}»: можно фото, скриншот или PDF`);
  return ok;
});
const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

/** обработчики формы: bind — на сам <form>, over — файл сейчас над формой (подсветить зону) */
export function useFileDrop(files: File[], onChange: (f: File[]) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    bind: {
      onPaste: (e: ClipboardEvent) => {
        const list = Array.from(e.clipboardData.files);
        // в буфере вместе с картинкой есть текст (копировали из документа), а курсор в поле — вставляется текст, как обычно
        const inText = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
        if (!list.length || (inText && e.clipboardData.types.includes("text/plain"))) return;
        e.preventDefault(); addFiles(files, allowed(list), onChange);
      },
      onDragEnter: (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } },
      onDragOver: (e: DragEvent) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setOver(true); } },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
      onDrop: (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); setOver(false); addFiles(files, allowed(Array.from(e.dataTransfer.files)), onChange); },
    },
  };
}
/** подсветка формы, пока файл над ней */
export const DROP_CLS = "bg-primary/8 outline-2 outline-offset-4 outline-dashed outline-primary/70";
