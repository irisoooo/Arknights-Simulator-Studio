export const PORTRAIT_DEFAULTS = { leftLight: 'auto', rightLight: 'auto', leftX: '0', rightX: '0' };
export const LINE_FIELDS = ['who', 'words', 'bg', 'left', 'right', 'audio', 'sfx', 'fit', 'side', ...Object.keys(PORTRAIT_DEFAULTS)];

export function parseStory(value) {
  if (value?.version !== 1 || typeof value.title !== 'string' || value.title.length > 64
      || !Array.isArray(value.nodes) || !value.nodes.length || value.nodes.length > 5000) {
    throw Error('剧本格式无效');
  }
  const nodes = value.nodes.map((node) => {
    if (node?.type === 'battle' && typeof node.level === 'string' && typeof node.name === 'string') {
      return { type: 'battle', level: node.level, name: node.name };
    }
    const line = { sfx: '', ...PORTRAIT_DEFAULTS, ...node };
    if (line.type !== 'line' || LINE_FIELDS.some((key) => typeof line[key] !== 'string')
        || !['cover', 'contain'].includes(line.fit) || !['', 'left', 'right'].includes(line.side)
        || [line.leftLight, line.rightLight].some(light => !['auto', 'normal', 'dim'].includes(light))
        || [line.leftX, line.rightX].some(x => !/^-?\d{1,2}$/.test(x) || Math.abs(Number(x)) > 30)) {
      throw Error('节点数据无效');
    }
    return { type: 'line', ...Object.fromEntries(LINE_FIELDS.map((key) => [key, line[key]])) };
  });
  return { version: 1, title: value.title, nodes };
}
