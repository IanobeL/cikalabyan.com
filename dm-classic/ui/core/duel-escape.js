export function duelEscapeTarget({ inspector, cardList, panel, editor } = {}) {
  if (inspector) return 'inspector';
  if (cardList) return 'cardList';
  if (panel) return 'panel';
  if (editor) return 'editor';
  return 'menu';
}
