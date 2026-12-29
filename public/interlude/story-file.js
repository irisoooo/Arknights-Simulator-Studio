const LIMIT = 8_388_608;
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function toBase64(bytes) {
  let chars = '';
  for (let i = 0; i < bytes.length; i += 0x4000) chars += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(chars).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function decodeStory(encoded) {
  if (!encoded || encoded.length > LIMIT || !/^[\w-]+$/.test(encoded)) throw Error('剧情文件无效');
  const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  let size = 0;
  const limited = stream.pipeThrough(new TransformStream({ transform(chunk, controller) {
    size += chunk.length;
    if (size > LIMIT) throw Error('剧情文件超过 8 MB');
    controller.enqueue(chunk);
  } }));
  return JSON.parse(await new Response(limited).text());
}

export async function openStoryFile(file) {
  if (!file || file.size > LIMIT * 2) throw Error('请选择有效的剧情文件');
  const text = await file.text();
  if (!/^\s*</.test(text)) return JSON.parse(text);
  const page = new DOMParser().parseFromString(text, 'text/html');
  return decodeStory(page.querySelector('meta[name="interlude-book"]')?.content);
}

export async function exportStory(book) {
  const json = new Blob([JSON.stringify(book)]);
  if (json.size > LIMIT) throw Error('剧情文件超过 8 MB');
  const bytes = new Uint8Array(await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  const encoded = toBase64(bytes);
  const destination = new URL('/interlude/index.html?reader=1', location.origin);
  if (encoded.length < 1_800_000) destination.hash = 'book=' + encoded;
  const title = esc(book.title || '未命名幕间');
  const transcript = book.nodes.map((n) => n.type === 'battle'
    ? '<h2>作战 · ' + esc(n.name || '未绑定关卡') + '</h2>'
    : '<p><strong>' + esc(n.who) + '</strong> ' + esc(n.words) + '</p>').join('');
  const instruction = destination.hash ? '在模拟器中播放' : '打开播放器，再选择本剧情文件';
  const page = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="interlude-book" content="' + encoded + '"><title>' + title + '</title>' +
    '<style>body{max-width:48rem;margin:3rem auto;padding:0 1rem;background:#111921;color:#f1f0ed;font:16px/1.6 system-ui,sans-serif}a,strong{color:#efc181}p{white-space:pre-wrap;overflow-wrap:anywhere}h2{font-size:1.1rem}</style>' +
    '<h1>' + title + '</h1><p><a href="' + esc(destination.href) + '">' + instruction + '</a></p><main>' + transcript + '</main></html>';
  const url = URL.createObjectURL(new Blob([page], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = (book.title.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/[. ]+$/, '') || '未命名幕间') + '.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
