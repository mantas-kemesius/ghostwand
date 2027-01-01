// The whole view before there is anything in it: every part in its place and at its size, still loading.
const Bone = ({ cls = "", ...style }: { cls?: string } & React.CSSProperties) => <i className={`bone ${cls}`} style={style} />;

/** The design to come, in the chosen size. */
export function LoadingArt({ w, h }: { w: number; h: number }) {
  const flat = w > h * 1.3, line = Math.max(8, Math.min(w, h) * 0.06), r = line / 3;
  return (
    <div className="art load1" role="status" aria-label="Claude is making your first design" style={{ width: w, height: h }}>
      <Bone left="8%" top="8%" width={flat ? "36%" : "70%"} height={line} borderRadius={r} />
      <Bone left="8%" top={`calc(8% + ${line * 1.6}px)`} width={flat ? "26%" : "48%"} height={line} borderRadius={r} />
      <Bone {...(flat ? { left: "52%", top: "8%", right: "8%", bottom: "8%" } : { left: "8%", top: "32%", right: "8%", bottom: "20%" })} borderRadius={r * 2} />
      <Bone left="8%" bottom="8%" width={flat ? "18%" : "34%"} height={line} borderRadius={r} />
    </div>
  );
}

const SCENES = [22, 15, 27, 14, 22];
/** The timeline to come: seconds, pictures, names and sound. */
export function LoadingTimeline() {
  const lane = (cls: string) => <div className={cls}>{SCENES.map((n, i) => <Bone key={i} cls="cell" left={`${SCENES.slice(0, i).reduce((a, b) => a + b, 0)}%`} width={`calc(${n}% - 3px)`} />)}</div>;
  return (
    <div className="tl" aria-hidden>
      <div className="lanes1">
        <div className="rule1 idle">{Array.from({ length: 36 }, (_, i) => <i key={i} style={{ left: `${(i / 36) * 100}%` }} />)}</div>
        {lane("film1")}{lane("names1")}<Bone cls="sound" />
      </div>
    </div>
  );
}
