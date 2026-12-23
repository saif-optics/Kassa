// Экран вместо раздела: адреса нет (#abc) или у роли нет к нему доступа. Названий разделов не показывает.
import { Home } from "lucide-react";
import { PageHead } from "@/components/PageHead";
import { Button } from "@/components/ui/button";
import { go } from "@/lib/go";

/** denied — раздел есть, но закрыт по правам; иначе такого адреса нет */
export function NoSection({ denied }: { denied: boolean }) {
  return (
    <PageHead title={denied ? "Нет доступа к этому разделу" : "Такого раздела нет"}
      sub={denied ? "Если он нужен для работы, обратитесь к владельцу." : "Проверьте адрес или выберите раздел в меню."}
      actions={<Button size="lg" className="rounded-full px-5" onClick={() => go("home")}><Home />На главную</Button>} />
  );
}
