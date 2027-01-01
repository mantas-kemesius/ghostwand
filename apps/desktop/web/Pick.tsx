// The dropdowns, built like T3 Code's (MIT): the same library (Base UI), sizes and behaviour. Styles: "Dropdowns" in style.css.
// data-dd marks what belongs to one, so that the app's single-key shortcuts and Pop leave it alone (History.tsx).
import { Combobox } from "@base-ui/react/combobox";
import { Popover } from "@base-ui/react/popover";
import { Select } from "@base-ui/react/select";
import { Check, ChevronDown, FolderPlus, Search } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { Brand } from "./api";
import { Badge } from "./Brand";
import { keys } from "./os";

export type Option = { value: string; name: string; hint?: string };
const MODELS: Option[] = [{ value: "", name: "Default model" }, { value: "opus", name: "Claude Opus" }, { value: "sonnet", name: "Claude Sonnet" }, { value: "haiku", name: "Claude Haiku" }];

/** A short list to choose one from. */
export function Pick({ label, title, value, options, onChange, cls = "" }: { label: string; title?: string; value: string; options: Option[]; onChange: (v: string) => void; cls?: string }) {
  return (
    <Select.Root value={value} onValueChange={(v) => onChange(v as string)} items={options.map((o) => ({ value: o.value, label: o.name }))} modal={false}>
      <Select.Trigger className={`dd ${cls}`} aria-label={label} title={title} data-dd="button"><span><Select.Value /></span><ChevronDown /></Select.Trigger>
      <Select.Portal>
        <Select.Positioner className="ddpos" sideOffset={4} align="start" alignItemWithTrigger={false}>
          <Select.Popup className="ddpop" data-dd="list">
            <Select.List className="ddlist">{options.map((o) => <Select.Item key={o.value} value={o.value} className="ddrow"><Select.ItemText>{o.name}</Select.ItemText>{o.hint && <small>{o.hint}</small>}</Select.Item>)}</Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

const Find = ({ placeholder, box }: { placeholder: string; box?: React.Ref<HTMLInputElement> }) => <label className="ddfind"><Search /><Combobox.Input ref={box} aria-label={placeholder} placeholder={placeholder} spellCheck={false} /></label>;

const ADD = "+";
/** Which product this is about: search, badges, and adding one at the end. */
export function ProductPick({ brands, none, value, onChange, add }: { brands: Brand[]; none: string; value: string; onChange: (id: string) => void; add: () => void }) {
  const rows: Option[] = [...brands.filter((b) => b.id !== none).map((b) => ({ value: b.id, name: b.name })), { value: none, name: "No product" }, { value: ADD, name: "Add product" }];
  const now = rows.find((r) => r.value === value) ?? null;
  const icon = (r: Option): ReactNode => (r.value === ADD ? <FolderPlus /> : r.value === none ? <span className="badge blank" aria-hidden /> : <Badge name={r.name} />);
  return (
    <Combobox.Root items={rows} value={now} onValueChange={(r) => { if (r) r.value === ADD ? add() : onChange(r.value); }} itemToStringLabel={(r: Option) => r.name} isItemEqualToValue={(a: Option, b: Option) => a.value === b.value} autoHighlight
      filter={(r: Option, q: string) => r.value === ADD || r.name.normalize("NFC").toLowerCase().includes(q.trim().normalize("NFC").toLowerCase())}>
      <Combobox.Trigger className="dd" aria-label={`Product: ${now?.name ?? "none"}`} title="What this is about. Claude uses its facts, colors and pictures." data-dd="button">{now && now.value !== none && <Badge name={now.name} />}<span>{now?.name ?? "Choose a product"}</span><ChevronDown /></Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner className="ddpos" sideOffset={4} align="start">
          <Combobox.Popup className="ddpop wide" data-dd="list" aria-label="Product">
            <Find placeholder="Search products..." />
            <Combobox.List className="ddlist">{(r: Option) => <Combobox.Item key={r.value} value={r} className="ddrow tall">{icon(r)}<span>{r.name}</span></Combobox.Item>}</Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

/** Which Claude model works on this project. */
export function ModelPick({ model, setModel }: { model: string; setModel: (v: string) => void }) {
  const [open, setOpen] = useState(false), search = useRef<HTMLInputElement>(null);
  const now = MODELS.find((m) => m.value === model) ?? MODELS[0];
  const choose = (m: Option) => { if (m.value !== now.value) setModel(m.value); setOpen(false); };
  const latest = useRef(choose); latest.current = choose;
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { const m = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && MODELS[Number(e.key) - 1]; if (m) { e.preventDefault(); e.stopPropagation(); latest.current(m); } };
    addEventListener("keydown", k, true);
    return () => removeEventListener("keydown", k, true);
  }, [open]);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger className="dd model" aria-label={`Claude model: ${now.name}`} data-dd="button"><Claude /><span>{now.name.replace("Claude ", "")}</span><ChevronDown /></Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="ddpos" sideOffset={4} side="top" align="end">
          <Popover.Popup className="ddpop wide" data-dd="list" aria-label="Choose model" initialFocus={search}>
              <Combobox.Root inline open items={MODELS} value={now} onValueChange={(m) => m && choose(m)} itemToStringLabel={(m: Option) => m.name} isItemEqualToValue={(a: Option, b: Option) => a.value === b.value} autoHighlight filter={(m: Option, q: string) => m.name.toLowerCase().includes(q.trim().toLowerCase())}>
                <Find placeholder="Search models..." box={search} />
                <Combobox.Empty className="ddnone">No models found</Combobox.Empty>
                <Combobox.List className="ddlist">{(m: Option) => <Combobox.Item key={m.value} value={m} className="ddrow tall" onClick={() => m.value === now.value && setOpen(false)}><Claude /><span>{m.name}</span>{m.value === now.value && <Check />}<kbd>{keys(MODELS.indexOf(m) + 1)}</kbd></Combobox.Item>}</Combobox.List>
              </Combobox.Root>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const Claude = () => <svg className="claudemark" viewBox="0 0 256 257" fill="currentColor" aria-hidden><path d="m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0 82.05 1.426l4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999-.064.065Z" /></svg>;
