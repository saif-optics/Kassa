// Доступ по ролям (как на рабочем сайте, dev/role/role.js): статус, точка и права из RPC my_access.
// owner и admin — всё; кассир, продавец и маркетолог — только разделы, которые открывают их права.
// Точки просмотра (viewPoints, с 07.12.2026): ограниченная роль видит ещё эти точки, а записывает только в основную.
import { createContext, createElement, useContext, type ReactNode } from "react";
import { client, demoPoint, demoRole, demoView, isDemo, setLimited } from "./source";
import { TAB_ALIAS, type Dest } from "./go";

export type Role = "owner" | "admin" | "cashier" | "seller" | "marketer";
export interface Access { role: Role; isOwner: boolean; isAdmin: boolean; point: string | null; viewPoints: string[]; perms: Record<string, boolean>; email: string }

export const ROLE_LABEL: Record<Role, string> = { owner: "Владелец", admin: "Админ", cashier: "Кассир", seller: "Продавец", marketer: "Маркетолог" };
const ROLES = Object.keys(ROLE_LABEL) as Role[];
// право, которое открывает раздел (остальные разделы — только owner/admin); «Главная» открыта всем
const TABP: Record<string, string> = { sales: "sales_view", analytics: "analytics", tasks: "tasks", plan: "plan_view", chat: "chat" };
// все права (ключи perms) — для набора по умолчанию
// fin — «Финансы» (группа в «Аналитике», с 18.12.2026): только владелец и админ по переключателю, ни в один набор по умолчанию не входит
const PERMS = ["sales_view", "sales_write", "sales_edit", "exp_view", "exp_add", "exp_edit", "cash_view", "debts_view", "att_view", "analytics", "export", "tasks", "plan_view", "chat", "fin"];
// набор по умолчанию для статуса (как SQL role_perms и ROLE_ON в users-admin)
const DEF: Record<string, string[]> = {
  cashier: PERMS.filter((k) => k !== "analytics" && k !== "export" && k !== "fin"),
  seller: ["sales_view", "exp_view", "exp_add", "att_view", "tasks", "plan_view", "chat"],
  marketer: ["sales_view", "analytics", "plan_view", "tasks", "chat"],
};
const toPerms = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, true]));
const make = (role: Role, point: string | null, perms: Record<string, boolean>, email: string, view: unknown = []): Access => {
  const isAdmin = role === "owner" || role === "admin";
  // точки просмотра: строки без повторов и без основной; у владельца и админа — нет
  const vp = isAdmin || !Array.isArray(view) ? [] : [...new Set(view.filter((x): x is string => typeof x === "string" && !!x && x !== point))];
  return { role, isOwner: role === "owner", isAdmin, point, viewPoints: vp, perms, email };
};

/** Права после входа. null — доступа нет (нет строки в members, отключён). Нет функции my_access (старая база) — владелец. */
export async function loadAccess(email: string): Promise<Access | null> {
  if (isDemo) {
    const r = ROLES.includes(demoRole as Role) ? (demoRole as Role) : "owner", lim = r !== "owner" && r !== "admin";
    // в демо права можно добавить адресом: &perms=sales_write,sales_edit
    const extra = (new URLSearchParams(location.search).get("perms") || "").split(",").filter((k) => PERMS.includes(k));
    // и точки просмотра: &view=Премиум,Яшнабад
    // и убрать право: &off=chat (кассир без чата)
    const off = (new URLSearchParams(location.search).get("off") || "").split(",");
    const a = make(r, lim ? demoPoint || "Премиум" : null, toPerms([...(DEF[r] || []), ...extra].filter((k) => !off.includes(k))), email, demoView);
    setLimited(!a.isAdmin, { point: a.point, view: a.viewPoints, perms: a.perms });
    return a;
  }
  const c = client();
  const mem = await c.from("members").select("email").limit(1);
  if (mem.error || !mem.data || !mem.data.length) return null;
  try {
    const r = await c.rpc("my_access");
    if (r.error) {
      if (/PGRST202|schema cache|could not find/i.test(String(r.error.code || "") + " " + String(r.error.message || ""))) { setLimited(false); return make("owner", null, {}, email); }
      return null;
    }
    const a = Array.isArray(r.data) ? r.data[0] : r.data;
    if (!a || !ROLES.includes(a.role)) return null;
    const out = make(a.is_owner === true ? "owner" : a.role, a.point || null, a.perms && typeof a.perms === "object" ? a.perms : {}, email, a.view_points);
    setLimited(!out.isAdmin);
    return out;
  } catch { return null; }
}

/** точки, которые видит роль: владелец и админ — все (all), остальные — основная и точки просмотра, в порядке списка all */
export function myPoints(a: Access, all: string[]): string[] {
  if (a.isAdmin) return all;
  const mine = [a.point, ...a.viewPoints].filter((x): x is string => !!x);
  return [...all.filter((p) => mine.includes(p)), ...mine.filter((p) => !all.includes(p))];
}
/** есть ли у роли точки просмотра (переключатель точек на страницах) */
export const hasViewPoints = (a: Access) => !a.isAdmin && a.viewPoints.length > 0;

/** есть ли право (владелец и админ — все) */
export const canPerm = (a: Access, k: string) => a.isAdmin || !!a.perms[k];
// демо: &off=fin убирает «Финансы» и у владельца (в боевом режиме у владельца право есть всегда)
const demoNoFin = isDemo && typeof location !== "undefined" && (new URLSearchParams(location.search).get("off") || "").split(",").includes("fin");
/** «Финансы» (группа показателей 60–68 в «Аналитике»): владелец — всегда; админ — только с perms.fin === true; остальные роли — никогда,
 *  даже если в perms стоит fin. canPerm для этого не годится: у любого админа он возвращает true. */
export const canFin = (a: Pick<Access, "role" | "perms">, noFin = demoNoFin) => (a.role === "owner" ? !noFin : a.role === "admin" && a.perms.fin === true);
/** можно ли открыть раздел: «Главная» — всем, «Офис» — только владельцу (не по правам, админу — нет),
 *  «Пользователи» и прочие — owner/admin, остальные по правам */
export function canTab(a: Access, id: string) {
  if (id === "office") return a.role === "owner";
  if (a.isAdmin || id === "home") return true;
  return !!TABP[id] && !!a.perms[TABP[id]];
}

const Ctx = createContext<Access | null>(null);
export const AccessProvider = ({ value, children }: { value: Access; children: ReactNode }) => createElement(Ctx.Provider, { value }, children);
export function useAccess(): Access {
  const a = useContext(Ctx);
  if (!a) throw new Error("useAccess вне AccessProvider");
  return a;
}

/** можно ли вести по ссылке: раздел закрыт по правам — элемент не делаем ссылкой. dest — {tab, params}, адрес «sales?sec=exp»
 *  или функция (своё действие на месте — всегда можно). Вне AccessProvider — можно. */
export function useCanGo() {
  const a = useContext(Ctx);
  return (dest: Dest | string | (() => void)) => {
    if (!a || typeof dest === "function") return true;
    const tab = (typeof dest === "string" ? dest : dest.tab).replace(/^#/, "").split("?")[0];
    return canTab(a, TAB_ALIAS[tab] || tab);
  };
}
