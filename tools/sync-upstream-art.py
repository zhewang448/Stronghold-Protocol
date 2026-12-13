"""Check the extended release tree against the upstream full ZIP. --apply fills missing art only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
# sganggs/Stronghold-Protocol v0.4.2, Stronghold-Protocol-v0.4.2.zip (not the update or lite ZIP).
SHA256 = '05266fd656c7b1fe8f43faddf60480293d34e170576b3deb87faf447a4f4def3'
PREFIX = 'Stronghold-Protocol/'
LOCAL = 'data/local-assets.json'
FX = 'data/local-fx.json'
INDEX = 'public/assets/local/fx/index.json'
TEXTURES = 'public/assets/local/fx/textures.json'


def paths(value):
    if isinstance(value, str) and value.startswith(('/assets/', '/fonts/')):
        yield 'public' + value
    elif isinstance(value, (dict, list)):
        for child in value.values() if isinstance(value, dict) else value:
            yield from paths(child)


def merge(doc, source, name):
    """Keep complete local records (including newer client fixes and skin variants)."""
    if (doc.get('format'), doc['version']) != (source.get('format'), source['version']):
        raise ValueError(f'incompatible format: {name}')
    if name in (LOCAL, FX):
        for group, entries in source['groups'].items():
            current = doc['groups'].setdefault(group, {})
            for key, entry in entries.items():
                current.setdefault(key, entry)
        doc['count'] = sum(map(len, doc['groups'].values()))
    else:
        keys = ('textures',) if name == TEXTURES else ('units', 'skills', 'skins', 'projectiles', 'prefabs')
        for field in keys:
            for key, entry in source[field].items():
                doc[field].setdefault(key, entry)


def write_atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(data)
    try:
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def sync(root, archive, apply):
    # Read only the pinned release's active manifests. Old hashed FX indexes in the ZIP are not used.
    def read(name):
        return json.loads(archive.read(PREFIX + name))

    old, docs, required = {}, {}, set()
    for name in (INDEX, TEXTURES, FX, LOCAL):
        old[name] = (root / name).read_bytes()
        docs[name] = json.loads(old[name])
        source = read(name)
        if name in (LOCAL, FX):
            required.update(paths(source))
        merge(docs[name], source, name)
    fx = docs[FX]['groups']['fx']
    if 'public' + fx['index']['path'] != INDEX or 'public' + fx['textures']['path'] != TEXTURES:
        raise ValueError('expected the extended release layout with index.json and textures.json')
    fx['index']['prefabs'] = len(docs[INDEX]['prefabs'])
    fx['textures']['count'] = len(docs[TEXTURES]['textures'])

    # The tracked web manifest is generated separately by fetch-assets. Never replace it with upstream's.
    required.update(paths(read('data/assets.json')))
    listed = set(paths(json.loads((root / 'data/assets.json').read_bytes())))
    for name in (LOCAL, FX):
        listed.update(paths(docs[name]))
    if required - listed:
        raise ValueError(f'current manifests would omit upstream files: {sorted(required - listed)[:10]}')

    missing = sorted(rel for rel in required if not (root / rel).is_file())
    changes = [name for name in docs if docs[name] != json.loads(old[name])]
    print(f'{len(required)} upstream files checked, {len(missing)} missing, {len(changes)} indexes to update')
    for name in changes:
        print(name)
    if not apply:
        return int(bool(missing or changes))
    for rel in missing:
        target = root / rel
        target.resolve().relative_to((root / 'public').resolve())
        target.parent.mkdir(parents=True, exist_ok=True)
        data = archive.read(PREFIX + rel)
        out = target.open('xb')
        try:
            with out:
                out.write(data)
        except BaseException:
            target.unlink(missing_ok=True)
            raise
    # Publish catalogs only after their files exist. A second run can finish an interrupted import.
    for name in changes:
        if (root / name).read_bytes() != old[name]:
            raise RuntimeError(f'concurrent edit: {name}')
        write_atomic(root / name, json.dumps(docs[name], ensure_ascii=False, separators=(',', ':')).encode())
    return 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('zip', type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    with args.zip.open('rb') as file:
        digest = hashlib.sha256()
        for chunk in iter(lambda: file.read(1024 * 1024), b''):
            digest.update(chunk)
        if digest.hexdigest() != SHA256:
            parser.error('expected the upstream v0.4.2 full ZIP (SHA-256 mismatch)')
        with ZipFile(file) as archive:
            raise SystemExit(sync(ROOT, archive, args.apply))
