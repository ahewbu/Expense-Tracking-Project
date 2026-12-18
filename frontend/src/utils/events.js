const listeners = new Set();
export const emitChange = (type = 'data') => listeners.forEach((fn) => fn(type));
export const subscribeChanges = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
