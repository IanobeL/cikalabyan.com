export function duelEscapeTarget({ inspector, cardList, panel, editor, handDrawer } = {}) {
  if (inspector) return 'inspector';
  if (cardList) return 'cardList';
  if (panel) return 'panel';
  if (editor) return 'editor';
  if (handDrawer) return 'handDrawer';
  return 'menu';
}
