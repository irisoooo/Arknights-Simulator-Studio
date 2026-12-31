
"""Import exact missing battle SFX from an explicitly supplied local audio bundle directory."""
import argparse
import json
from pathlib import Path
import re
import subprocess
from uuid import uuid4

import UnityPy
import aklz4  # Register the local client's bundle compression.
from imageio_ffmpeg import get_ffmpeg_exe


ROOT = Path(__file__).resolve().parents[2]
SFX_URL = re.compile(r'/assets/audio/sfx/(player|enemy|battle)/([a-z0-9_/-]+)\.mp3', re.IGNORECASE)


def import_missing(source, rows, invalid):
    pending = {}
    for row in rows:
        match = SFX_URL.fullmatch(row.get('url', ''))
        if not match or (row.get('status') != '缺文件' and row.get('url') not in invalid):
            continue
        relative = Path(match[1], match[2] + '.mp3')
        destination = ROOT / 'public/assets/audio/sfx' / relative
        if not destination.exists() or row['url'] in invalid:
            key = (relative.parts[0].lower(), relative.stem.lower())
            pending.setdefault(key, {})[destination] = row['url'] in invalid

    count = 0
    for group in sorted({group for group, _ in pending}):
        bundles = sorted((source / group).glob('*.ab'))
        if group == 'battle':
            bundles += sorted((source.parent / 'persist_se').glob('persist_se_*.ab'))
        for bundle in bundles:
            if not any(entry[0] == group for entry in pending):
                break
            if bundle.name.startswith('music'):
                continue
            env = UnityPy.load(str(bundle))
            for item in env.objects:
                if item.type.name != 'AudioClip':
                    continue
                clip = item.read()
                key = (group, clip.m_Name.lower())
                if key not in pending:
                    continue
                samples = clip.samples
                if len(samples) != 1:
                    continue
                wav = next(iter(samples.values()))
                for destination, replace_invalid in pending.pop(key).items():
                    destination.parent.mkdir(parents=True, exist_ok=True)
                    temporary = destination.with_suffix('.' + uuid4().hex + '.tmp')
                    try:
                        subprocess.run(
                            [get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
                             '-map', '0:a:0', '-c:a', 'libmp3lame', '-q:a', '2', '-f', 'mp3', str(temporary)],
                            input=wav, check=True,
                        )
                        if not destination.exists() or replace_invalid:
                            temporary.replace(destination)
                            count += 1
                    finally:
                        temporary.unlink(missing_ok=True)
    return count, sorted(path.name for paths in pending.values() for path in paths)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path, help='本机 sound_beta_2 目录')
    parser.add_argument('--report', required=True, type=Path, help='check-battle-assets.mjs 的 JSON 报告')
    parser.add_argument('--replace-invalid', action='store_true', help='替换报告中明确无法解码的音效')
    args = parser.parse_args()
    if not args.source.is_dir():
        parser.error('音效包目录不存在')
    report = json.loads(args.report.read_text(encoding='utf-8'))
    failures = report.get('battleSoundDecodeFailures', []) if args.replace_invalid else []
    invalid = {row['url'] for row in failures}
    count, missing = import_missing(args.source, [*report['soundRows'], *failures], invalid)
    print(json.dumps({'imported': count, 'remaining': missing}, ensure_ascii=False))


if __name__ == '__main__':
    main()

