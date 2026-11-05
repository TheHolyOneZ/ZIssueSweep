import s from "./Background.module.css";

export function Background() {
  return (
    <div className={s.bg} aria-hidden="true">
      <div className={`${s.blob} ${s.b1}`} />
      <div className={`${s.blob} ${s.b2}`} />
      <div className={`${s.blob} ${s.b3}`} />
      <div className={s.grid} />
      <div className={s.grain} />
    </div>
  );
}
