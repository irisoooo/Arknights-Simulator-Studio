"""Prepare the Interlude library from locally installed AVG bundles."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import subprocess
from uuid import uuid4

import UnityPy
import aklz4  # registers the installed client's bundle compression
from PIL import Image
from UnityPy.classes.PPtr import PPtr
from UnityPy.export.Texture2DConverter import get_image_from_texture2d
from imageio_ffmpeg import get_ffmpeg_exe

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / 'public/assets/local/interlude'
IMAGE_DIRS = {'characters': 'portrait', 'bg': 'background', 'backgrounds': 'background',
              'images': 'background', 'imgs': 'background'}


def sprite_image(sprite, alpha=None):
    render = sprite.m_RD
    if alpha and alpha['m_PathID'] and not render.alphaTexture:
        render.alphaTexture = PPtr(**alpha, assetsfile=sprite.assets_file)
    if render.alphaTexture and not sprite.m_SpriteAtlas:
        color = render.texture.deref_parse_as_object()
        mask = render.alphaTexture.deref_parse_as_object()
        if (color.m_Width, color.m_Height) != (mask.m_Width, mask.m_Height):
            rgb = get_image_from_texture2d(color, False).convert('RGB')
            channel = get_image_from_texture2d(mask, False).getchannel('R')
            channel = channel.resize(rgb.size, Image.Resampling.BILINEAR)
            key = (render.texture.path_id, render.alphaTexture.path_id)
            sprite.assets_file._cache[key] = Image.merge('RGBA', (*rgb.split(), channel))
    return sprite.image.convert('RGBA')


def portrait_images(objects, bundle):
    by_id = {item.path_id: item for item in objects}
    used = set()
    for item in objects:
        if item.type.name != 'MonoBehaviour':
            continue
        try:
            meta = item.read_typetree()
        except Exception:
            continue
        groups = meta.get('spriteGroups')
        if not groups:
            for part in meta.get('sprites', []):
                sprite = by_id.get(part['sprite']['m_PathID'])
                if sprite and sprite.type.name == 'Sprite' and sprite.path_id not in used:
                    used.add(sprite.path_id)
                    data = sprite.read()
                    yield data.m_Name, sprite_image(data, part.get('alphaTex'))
            continue
        for index, group in enumerate(groups, 1):
            parts = []
            for part in group['sprites']:
                sprite = by_id.get(part['sprite']['m_PathID'])
                if sprite and sprite.type.name == 'Sprite':
                    used.add(sprite.path_id)
                    parts.append((sprite.read(), part.get('alphaTex')))
            body = next((part for part in parts if not part[0].m_Name.split('$')[0].isdigit()), None)
            if not body:
                continue
            name = bundle if len(groups) == 1 else f'{bundle}_variant{index}'
            image = sprite_image(*body)
            pos, size = group['facePos'], group['faceSize']
            face = next((part for part in parts if part[0].m_Name.split('$')[0] == '1'), None)
            if face and size['x'] > 0 and size['y'] > 0:
                offset = body[0].m_RD.textureRectOffset
                patch = sprite_image(*face)
                patch = patch.resize((round(size['x']), round(size['y'])), Image.Resampling.LANCZOS)
                x = round(pos['x'] - offset.x)
                y = round(pos['y'] - (body[0].m_Rect.height - image.height - offset.y))
                image.alpha_composite(patch, (x, y))
            yield name, image
    for item in objects:
        if item.type.name == 'Sprite' and item.path_id not in used:
            sprite = item.read()
            yield sprite.m_Name, sprite_image(sprite)


def usable_portrait(image):
    return max(image.size) > 128


def save_image(kind, group, name, image, overwrite=False):
    name = safe_name(name)
    file = OUTPUT / kind / group / f'{name}.webp'
    if overwrite or not file.exists() or file.stat().st_size < 12:
        file.parent.mkdir(parents=True, exist_ok=True)
        image.thumbnail((1600, 1440), Image.Resampling.LANCZOS)
        temp = file.with_suffix(f'.{uuid4().hex}.part')
        image.save(temp, format='WEBP', quality=87, method=2)
        temp.replace(file)
    return entry(file, kind, name)


def safe_name(name):
    return re.sub(r'[^\w.$-]', '_', name)


def entry(file, kind, label):
    path = file.relative_to(OUTPUT).as_posix()
    return {'type': kind, 'url': f'/assets/local/interlude/{path}', 'label': label}


def extract(job, overwrite=False):
    kind, group, path = job
    stem = path.name.split('.')[0]
    objects = list(UnityPy.load(str(path)).objects)
    if kind == 'portrait':
        return [save_image(kind, stem, name, image, overwrite) for name, image in portrait_images(objects, stem) if usable_portrait(image)]
    if kind == 'background':
        sprites = [item for item in objects if item.type.name == 'Sprite']
        return [save_image(kind, group if kind == 'background' else stem, sprite.m_Name, sprite.image)
                for sprite in (item.read() for item in sprites)]
    result = []
    for item in objects:
        if item.type.name != 'AudioClip':
            continue
        clip = item.read()
        for name, wav in clip.samples.items():
            label = safe_name(Path(name).stem)
            file = OUTPUT / kind / f'{label}.ogg'
            if not file.exists() or file.stat().st_size < 5000:
                file.parent.mkdir(parents=True, exist_ok=True)
                temp = file.with_suffix('.partial')
                subprocess.run([get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-y', '-i', 'pipe:0',
                                '-c:a', 'libvorbis', '-q:a', '4', '-f', 'ogg', str(temp)], input=wav, check=True)
                temp.replace(file)
            result.append(entry(file, kind, label))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundles', type=Path, nargs='+', help='StreamingAssets/AB/Windows, then optional PersistentData/Bundles')
    parser.add_argument('--refresh-portraits', action='store_true', help='refresh existing portrait WebP files')
    parser.add_argument('--audio-only', action='store_true', help='reuse images already extracted')
    args = parser.parse_args()
    jobs = {}
    for root in args.bundles:
        for folder, kind in IMAGE_DIRS.items():
            for file in sorted((root / 'avg' / folder).glob('*.ab')):
                jobs[kind, folder, file.name.split('.')[0]] = (kind, folder, file)
        audio = root / 'audio/sound_beta_2'
        for file in sorted((audio / 'music').rglob('*.ab')):
            if re.match(r'm_(avg|dia|story)_', file.name, re.I):
                jobs['music', '', file.name.split('.')[0]] = ('music', '', file)
        for file in sorted(audio.glob('avg_se*.ab')):
            jobs['sfx', '', file.name.split('.')[0]] = ('sfx', '', file)
    if not jobs:
        parser.error('no local AVG bundles found')
    catalog = {}
    def record(job, run):
        try:
            for item in run():
                catalog[item['url']] = item
        except Exception as error:
            print(f'{job[2].name}: {error}', flush=True)

    images = [job for job in jobs.values() if job[0] in IMAGE_DIRS.values()]
    if args.refresh_portraits or args.audio_only:
        kinds = ('background', 'music', 'sfx') if args.refresh_portraits else ('portrait', 'background')
        for kind in kinds:
            for file in (OUTPUT / kind).rglob('*.webp' if kind in IMAGE_DIRS.values() else '*.ogg'):
                if kind == 'portrait':
                    with Image.open(file) as image:
                        if not usable_portrait(image):
                            continue
                item = entry(file, kind, file.stem)
                catalog[item['url']] = item
    if not args.audio_only:
        with ThreadPoolExecutor(max_workers=5) as pool:
            tasks = {pool.submit(extract, job, args.refresh_portraits): job for job in images
                     if not args.refresh_portraits or job[0] == 'portrait'}
            for task, job in tasks.items():
                record(job, task.result)
    for job in jobs.values():
        if not args.refresh_portraits and job[0] in ('music', 'sfx'):
            record(job, lambda: extract(job))
    OUTPUT.mkdir(parents=True, exist_ok=True)
    index = OUTPUT / 'catalog.json'
    temp = index.with_suffix('.tmp')
    temp.write_text(json.dumps(sorted(catalog.values(), key=lambda item: item['url']), ensure_ascii=False), encoding='utf-8')
    temp.replace(index)
    for kind in ('portrait', 'background', 'music', 'sfx'):
        print(kind, sum(item['type'] == kind for item in catalog.values()), flush=True)


if __name__ == '__main__':
    main()
