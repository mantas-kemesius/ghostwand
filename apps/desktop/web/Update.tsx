import { ArrowDownToLine } from "lucide-react";
import { useState } from "react";

import { api, type Update } from "./api";

/** A new version is there. It never interrupts Claude: the restart waits until everything is done. */
export function UpdateBanner({ update, busy, fail }: { update: Update; busy: boolean; fail: (e: unknown) => void }) {
  const [gone, setGone] = useState(""), [waits, setWaits] = useState(false), hand = update.state === "manual";
  if (gone === update.version) return null;
  return (
    <aside className="update" role="status" aria-label="Update available">
      <i><ArrowDownToLine /></i>
      <b>Update available</b>
      <p>{waits && busy ? "Ghostwand restarts by itself as soon as the current work is done." : hand ? `Ghostwand ${update.version} is out. Download it to replace this version.` : busy ? `Ghostwand ${update.version} is ready. It restarts when the current work is done.` : `Ghostwand ${update.version} is ready. Restart to use it.`}</p>
      {update.notes && !waits && <p className="notes">{update.notes}</p>}
      <div>
        {waits && busy ? <button onClick={() => { setWaits(false); api.update(false).catch(fail); }}>Cancel</button> : <>
          <button className="go" onClick={() => { setWaits(!hand); api.update(true).catch((e) => { setWaits(false); fail(e); }); if (hand) setGone(update.version); }}>{hand ? "Download" : "Restart to update"}</button>
          <button title={hand || update.asks ? undefined : "It updates by itself the next time you open Ghostwand."} onClick={() => setGone(update.version)}>Not now</button></>}
      </div>
    </aside>
  );
}
