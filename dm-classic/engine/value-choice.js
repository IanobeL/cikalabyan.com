// Scalar choices carry language-free values. Bind before validating/executing
// their continuation, so no unresolved variable enters ordinary selectors.
export function bindChoice(node, value) {
  if (node === '$choice') return value;
  if (Array.isArray(node)) return node.map((x) => bindChoice(x, value));
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, bindChoice(v, value)]));
  return node;
}

export function valueChoiceProblem(node, nodeProblem) {
  if (!['race', 'civ', 'number'].includes(node.kind)) return 'bad value choice kind';
  if (node.kind === 'number') {
    if (node.options !== undefined) return 'number choice cannot enumerate a restricted domain';
    if (node.max !== undefined && (!Number.isSafeInteger(node.max) || node.max < 0)) return 'bad number maximum';
  } else {
    if (node.max !== undefined || !Array.isArray(node.options) || !node.options.length || new Set(node.options).size !== node.options.length) return 'bad value options';
    if (node.options.some((x) => typeof x !== 'string' || (node.kind === 'civ' && !['light', 'water', 'darkness', 'fire', 'nature'].includes(x)))) return 'bad value option';
  }
  const value = node.kind === 'number' ? 0 : node.options[0];
  if (!JSON.stringify(node.do).includes('"$choice"')) return 'unbound value choice';
  return nodeProblem(bindChoice(node.do, value));
}
