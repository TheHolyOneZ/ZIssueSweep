export function installMouseFocusRelease(): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.detail === 0) return;
    const target = e.target instanceof Element ? e.target : null;
    const el = target?.closest<HTMLElement>('button, a[href], [role="tab"], [role="radio"]');
    if (!el || el.closest('[role="dialog"], [role="menu"], [role="listbox"], [data-layer], form')) return;
    requestAnimationFrame(() => {
      if (document.activeElement === el) el.blur();
    });
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
