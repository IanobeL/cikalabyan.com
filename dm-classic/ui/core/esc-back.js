export function escapeAction({ prevented = false, blocked = false, editing = false, repeat = false, layers = [], back = null } = {}) {
  if (prevented || blocked) return null;
  if (repeat) return 'hold';
  if (editing) return 'blur';
  return layers.find(Boolean) || back;
}

export function bindEscape({ layers = () => [], back = () => null, blocked = () => false, defer = false } = {}, host = window) {
  const handle = (event) => {
    if (event.key !== 'Escape') return;
    const run = () => {
      const target = event.target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
      const action = escapeAction({
        prevented: event.defaultPrevented,
        blocked: !!document.querySelector('[data-opening]') || blocked(),
        editing: !!target,
        repeat: event.repeat,
        layers: layers(),
        back: back()
      });
      if (!action) return;
      event.preventDefault();
      if (action === 'blur') target.blur();
      else if (action !== 'hold') action();
    };
    if (defer) queueMicrotask(run); else run();
  };
  host.addEventListener('keydown', handle);
  return () => host.removeEventListener('keydown', handle);
}
