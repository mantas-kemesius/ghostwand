import type { Brand, FullImage, Limits, Setup, Theme, Update, Draft } from "../shared/types.ts";

export type * from "../shared/types.ts";
/** Single images, put aside until after the launch. Projects that are images still open and work. */
export const IMAGES: boolean = false;

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, { method, headers: body ? { "content-type": "application/json" } : method === "GET" ? {} : { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error ?? res.statusText);
  return out as T;
}
export const api = {
  state: () => call<{ drafts: Draft[]; limits: Limits | null; brands: Brand[]; theme: Theme; welcome: boolean; studio: boolean; dev?: boolean; update: Update | null }>("state"),
  update: (on: boolean) => call<object>("update", "POST", { on }),
  get: (id: string) => call<FullImage>(`drafts/${id}`),
  version: (id: string, n: number) => call<any>(`drafts/${id}/versions/${n}`),
  create: (b: { kind: "image"; brand: string; title: string; idea: string; model?: string; video?: boolean } | { kind: "example" }) => call<{ id: string }>("drafts", "POST", b),
  post: (id: string, action: string, body: object = {}) => call<object>(`drafts/${id}/${action}`, "POST", body),
  theme: (theme: Theme) => call<object>("theme", "POST", { theme }),
  brand: (id: string, b: Partial<Brand>) => call<Brand>(id ? `brands/${id}` : "brands", "POST", b),
  noBrand: (id: string) => call<object>(`brands/${id}`, "DELETE"),
  voice: (key: string) => call<{ studio: boolean }>("voice", "POST", { key }),
  setup: () => call<Setup>("setup"),
  welcomed: () => call<object>("welcomed", "POST", {}),
  importLink: (url: string, id = "") => call<Brand>("brands/import", "POST", { url, id }),
  picture: async (id: string, f: File, inspiration = false) => {
    if (f.size > 25e6) throw new Error("That file is over 25 MB");
    const url = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(f); });
    return call<Brand>(`brands/${id}/picture`, "POST", { name: f.name, data: url.slice(url.indexOf(",") + 1), inspiration });
  },
  keepObject: (id: string, name: string, object: unknown) => call<Brand>(`brands/${id}/object`, "POST", { name, object }),
  keepDrawing: (id: string, name: string, html: string) => call<Brand>(`brands/${id}/drawing`, "POST", { name, html }),
  noPicture: (id: string, name: string, inspiration = false) => call<Brand>(`brands/${id}/${inspiration ? "inspiration/" : ""}${encodeURIComponent(name)}`, "DELETE"),
  forget: (id: string, key: string) => call<Brand>(`brands/${id}/taste/${key}`, "DELETE"),
  del: (id: string) => call<object>(`drafts/${id}`, "DELETE"),
};
