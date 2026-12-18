// The two requests are independent. Snapshot requests never spend AI quota.
// A session scope prevents old responses from updating a new account's UI.
export function createInsightsLoader({ fetchSnapshot, fetchGenerated, onData, onLoading, onError, formatError }) {
  const newScope = () => ({ data: null, revision: 0, snapshot: null, queued: false, generation: null });
  let scope = newScope();
  const current = (s) => scope === s;
  const publish = (s, data) => {
    if (!current(s)) return;
    s.data = data;
    onData(data);
  };
  const loading = (s) => {
    if (current(s)) onLoading(Boolean(s.generation || (s.snapshot && !s.data)));
  };
  const snapshot = () => {
    const s = scope;
    s.revision += 1;
    if (s.snapshot) {
      s.queued = true;
      return s.snapshot;
    }
    const job = Promise.resolve().then(async () => {
      do {
        if (!current(s)) return null;
        s.queued = false;
        const revision = s.revision;
        try {
          const data = await fetchSnapshot();
          if (!current(s)) return null;
          if (revision === s.revision) {
            publish(s, data);
            if (!s.generation) onError('');
          }
        } catch (error) {
          if (!current(s)) return null;
          if (revision === s.revision) onError(formatError(error));
          if (!s.queued) return null;
        }
      } while (s.queued);
      return s.data;
    }).finally(() => {
      s.snapshot = null;
      loading(s);
    });
    s.snapshot = job;
    loading(s);
    return job;
  };
  const generate = (force = false) => {
    const s = scope;
    if (s.generation) return s.generation;
    const job = Promise.resolve().then(async () => {
      if (!current(s)) return;
      onError('');
      // On opening, check current statistics and the server cache first.
      // A manual refresh is explicit and bypasses a valid cache.
      if (!force) {
        const data = await (s.snapshot || snapshot());
        if (!current(s) || !data) return;
        if (!data.recommendations_stale && data.ai_status !== 'not_generated' && data.ai_status !== 'unavailable') return;
      }
      if (!current(s)) return;
      const revision = s.revision;
      try {
        const data = await fetchGenerated(force);
        if (!current(s)) return;
        if (revision === s.revision) {
          s.revision += 1; // invalidate an older in-flight snapshot
          publish(s, data);
        } else {
          // A mutation or focus refresh occurred during the AI request.
          // Fetch the latest server snapshot, never overwrite newer statistics.
          await snapshot();
        }
        if (current(s) && data.ai_status === 'unavailable') onError('Рекомендации ИИ временно недоступны. Попробуйте обновить анализ.');
      } catch (error) {
        if (current(s)) onError(formatError(error));
      }
    }).finally(() => {
      s.generation = null;
      loading(s);
    });
    s.generation = job;
    loading(s);
    return job;
  };
  return {
    snapshot, generate,
    reset(notify = true) {
      scope = newScope();
      if (notify) { onData(null); onLoading(false); onError(''); }
    },
  };
}
