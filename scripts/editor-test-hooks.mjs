// Minimal deterministic hooks/JSX host for exercising editor event handlers in Node.
// It deliberately leaves child components unmounted; tests inspect their public props.
let active;
export const Fragment = Symbol('Fragment');
export function jsx(type, props, key) { return { type, props: props ?? {}, key }; }
export const jsxs = jsx;
export const jsxDEV = jsx;
export function useState(initial) {
  const host = active, index = host.cursor++;
  if (!(index in host.slots)) host.slots[index] = typeof initial === 'function' ? initial() : initial;
  return [host.slots[index], (value) => {
    host.slots[index] = typeof value === 'function' ? value(host.slots[index]) : value;
  }];
}
export function useRef(initial) {
  const host = active, index = host.cursor++;
  if (!(index in host.slots)) host.slots[index] = { current: initial };
  return host.slots[index];
}
export function useEffect(effect, deps) {
  const host = active, index = host.cursor++;
  const old = host.slots[index];
  if (!old || !deps || deps.some((dep, i) => !Object.is(dep, old.deps?.[i]))) {
    host.pending.push(() => {
      old?.cleanup?.();
      host.slots[index] = { deps, cleanup: effect() };
    });
  }
}
export function createHookHost() {
  const host = { cursor: 0, slots: [], pending: [] };
  return {
    render(Component, props, attach) {
      host.cursor = 0;
      host.pending = [];
      active = host;
      let tree;
      try { tree = Component(props); } finally { active = undefined; }
      attach?.(tree);
      host.pending.forEach((effect) => effect());
      return tree;
    },
    dispose() { host.slots.forEach((slot) => slot?.cleanup?.()); },
  };
}
