"""Local official art for the SI operator roster.
The official client's sprite packs and defaultskin prefab supply the pictures and Front/Back models.
No downloads, skin packs or changes to gameplay data. Partial/missing installs keep fallbacks.
"""
import json
import re
import subprocess
from pathlib import Path

SUB = 'operator-art'
ILLUST_SUB = 'char/illust'
CHAR = re.compile(r'^char_[0-9]+_[a-z0-9]+$')
# Bound the roster art batch while preserving the existing extraction limit.
MAX_OPERATORS = 256
PICTURES = {'avatar': ('spritepack/ui_char_avatar_*.ab', ''),
            'portrait': ('spritepack/char_portrait_*.ab', '_1')}


def references(root, full=False):
    reader = Path(__file__).with_name('operator-art.mjs')
    # Fail visibly rather than silently turning a discovery failure into an empty successful extraction.
    args = ['node', str(reader), str(root)] + (['--full'] if full else [])
    return json.loads(subprocess.check_output(args, timeout=30))


def plan(ids):
    """Bound table-backed discovery ids before planning base/E2 sprites and default battle models."""
    selected = sorted({cid for cid in ids if isinstance(cid, str) and CHAR.fullmatch(cid)})[:MAX_OPERATORS]
    return [{'id': cid, 'bundle': f'chararts/{cid}.ab', 'prefab': f'/{cid}/defaultskin.prefab',
             'pictures': {kind: {'bundles': glob, 'names': {kind: cid + suffix, kind + 'E2': cid + '_2'}}
                          for kind, (glob, suffix) in PICTURES.items()},
             'spines': {face: f'spine/char/{cid}/{face}' for face in ('front', 'back')}}
            for cid in selected]


def merge_chars(old, new):
    """[ASSUMED] Keep earlier successful slots when a partial game install cannot re-extract them."""
    out = dict(old or {})
    for cid, art in new.items():
        prev = out.get(cid) or {}
        out[cid] = {**prev, **art}
        if prev.get('spine') or art.get('spine'):
            out[cid]['spine'] = {**prev.get('spine', {}), **art.get('spine', {})}
    return dict(sorted(out.items()))


def export_illustrations(ab_root, out_root, groups, log, ids):
    import aklz4  # noqa: F401
    import UnityPy
    from PIL import Image
    from fx import resolve_bundle

    destination = Path(out_root) / ILLUST_SUB
    destination.mkdir(parents=True, exist_ok=True)
    entries = groups.setdefault(ILLUST_SUB, {})
    for cid in ids:
        if not CHAR.fullmatch(cid):
            continue
        bundle = resolve_bundle(ab_root, f'chararts/{cid}.ab')
        if not bundle.is_file():
            continue
        try:
            env = UnityPy.load(str(bundle))
            named = {}
            for obj in env.objects:
                if obj.type.name == 'Texture2D':
                    data = obj.read()
                    named[data.m_Name] = data
            for phase in (2, 1):
                stem = f'{cid}_{phase}'
                name = f'illust_{stem}_material.mat'
                ref = next((ref for path, ref in env.container.items() if path.endswith('/' + name)), None)
                color, matte = named.get(stem), named.get(stem + '[alpha]')
                if ref is not None:
                    textures = dict(ref.read().m_SavedProperties.m_TexEnvs)
                    main, alpha = textures.get('_MainTex'), textures.get('_AlphaTex')
                    if main and main.m_Texture.m_PathID:
                        color = main.m_Texture.read()
                    if alpha and alpha.m_Texture.m_PathID:
                        matte = alpha.m_Texture.read()
                if color is None:
                    continue
                image = color.image.convert('RGBA')
                # Unity's illustration material reads opacity from this separate texture when present.
                if matte is not None:
                    mask = matte.image.convert('L').resize(image.size, Image.Resampling.BILINEAR)
                    image.putalpha(mask)
                if image.getchannel('A').getextrema()[0] == 255:
                    continue
                image.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
                bounds = image.getchannel('A').point(lambda a: 255 if a >= 12 else 0).getbbox()
                if not bounds:
                    continue
                x0, y0, x1, y1 = bounds
                filename = f'{cid}_{phase}.webp'
                image.save(destination / filename, 'WEBP', quality=92, method=4)
                entries[cid] = {'path': f'/assets/local/{ILLUST_SUB}/{filename}', 'kind': 'Texture2D',
                                'w': image.width, 'h': image.height, 'phase': phase,
                                'bounds': [x0, y0, x1 - x0, y1 - y0]}
                break
        except Exception as err:
            log(f'warn illustration {cid}: {err}')
    log(f'illustrations: {len(entries)}/{len(ids)}')
    return len(entries)


def export(ab_root, out_root, groups, log, ids):
    import aklz4  # noqa: F401 (the existing local-client decoder)
    import UnityPy
    from extract import prefab_spine_nodes, write_spine

    jobs, chars, count = plan(ids), {}, 0
    if not jobs:
        return chars, count
    for kind, (glob, _suffix) in PICTURES.items():
        wanted = {name: (job['id'], slot) for job in jobs for slot, name in job['pictures'][kind]['names'].items()}
        for bundle in sorted(Path(ab_root).glob(glob)):
            if not wanted:
                break
            try:
                env = UnityPy.load(str(bundle))
            except Exception as err:
                log(f'warn {bundle.name}: {err}')
                continue
            for obj in env.objects:
                try:
                    if obj.type.name != 'Sprite':
                        continue
                    sprite = obj.read()
                    if sprite.m_Name not in wanted:
                        continue
                    cid, slot = wanted[sprite.m_Name]
                    img = sprite.image
                    sub, name = f'char/{kind}/{cid}', sprite.m_Name
                    target = Path(out_root) / sub / (name + '.png')
                    target.parent.mkdir(parents=True, exist_ok=True)
                    img.save(target)
                    url = f'/assets/local/{sub}/{name}.png'
                    groups.setdefault(sub, {})[name] = {'path': url, 'w': img.width, 'h': img.height, 'kind': 'Sprite'}
                    chars.setdefault(cid, {})[slot] = url
                    del wanted[name]
                    count += 1
                    log(f'{bundle.name}: {name} -> {sub}/{name}.png')
                except Exception as err:
                    # One unreadable sprite must not hide later valid sprites in this bundle.
                    log(f'warn {bundle.name} sprite: {err}')
        for name in sorted(wanted):
            log(f'skip (not found) {kind} {name}')
    for job in jobs:
        cid, bundle = job['id'], Path(ab_root) / job['bundle']
        if not bundle.is_file():
            log(f'skip (not found) {job["bundle"]}')
            continue
        try:
            env = UnityPy.load(str(bundle))
            objects = {o.path_id: o for o in env.objects}
            ref = next((v for k, v in env.container.items() if k.endswith(job['prefab'])), None)
            nodes = prefab_spine_nodes(ref.read_typetree(), objects) if ref else []
            for face, sub in job['spines'].items():
                node = next((n for n in nodes if n[0].lower() == face), None)
                sda = objects.get(node[2]['m_PathID']) if node and not node[2].get('m_FileID') else None
                if sda is None:
                    log(f'skip (not found) {cid} {face}')
                    continue
                n = write_spine(objects, sda.read_typetree(), sub, cid, out_root, groups, log)
                if not n:
                    continue
                count += n
                files = groups[sub]
                skel = next(k for k in files if k.endswith('.skel'))
                reader = Path(__file__).with_name('operator-art.mjs')
                meta = json.loads(subprocess.check_output(['node', str(reader), '--spine', str(Path(out_root) / sub / skel)], timeout=30))
                chars.setdefault(cid, {}).setdefault('spine', {})[face] = {
                    **meta, 'skel': files[skel]['path'], 'atlas': files[skel[:-5] + '.atlas']['path'],
                    'textures': [files[k]['path'] for k in sorted(files) if k.endswith('.png')]}
                log(f'{job["bundle"]}: {face} -> {sub} ({n} files)')
        except Exception as err:
            log(f'warn {cid}: {err}')
    return chars, count
