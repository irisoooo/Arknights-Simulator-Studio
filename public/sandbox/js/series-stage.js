export function seriesStageUrl(id) {
  return typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)
    ? '/studio/workspace.html#story-stage/' + encodeURIComponent(id) : '';
}
