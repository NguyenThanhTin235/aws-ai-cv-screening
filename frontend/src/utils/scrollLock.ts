let activeLocks = 0;
let previousOverflowY = '';
let previousPaddingRight = '';

export function lockDocumentScroll(): () => void {
  const root = document.documentElement;

  if (activeLocks === 0) {
    previousOverflowY = root.style.overflowY;
    previousPaddingRight = root.style.paddingRight;

    const scrollbarWidth = window.innerWidth - root.clientWidth;
    root.style.overflowY = 'hidden';
    if (scrollbarWidth > 0) {
      root.style.paddingRight = `${scrollbarWidth}px`;
    }
  }

  activeLocks += 1;
  let released = false;

  return () => {
    if (released) return;
    released = true;
    activeLocks = Math.max(0, activeLocks - 1);

    if (activeLocks === 0) {
      root.style.overflowY = previousOverflowY;
      root.style.paddingRight = previousPaddingRight;
    }
  };
}
