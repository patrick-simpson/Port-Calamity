# Every car's far level in two small files, lifted byte for byte out of the cars' own files in public/models:
#   cars_far.glb    the fourteen first kinds (all a phone fetches of the cars before the game starts)
#   cars_far2.glb   the real cars that came later (LATE), those of them whose file is there; fetched once the game is played
#
#   python tools/blender/farpack.py          any Python 3, nothing to install, a second or two; no Blender needed
#
# cars.py runs it after every export and for `-- --far`. In each file a kind's nodes are <kind>_LOD2 (its last LODn) and its
# lamp marks <kind>_HEAD_L and so on, and SEAT and BEACON. The far wheel is left behind: the game draws one wheel of its
# own for every kind there (src/ent/vehicleModels.ts farWheelGeometry). Nothing is rebuilt and the full files are only
# read, so the two cannot differ in shape.
# CARS_OUT=<folder>: write there, and take a kind's file from there first where it has one.
import json, os, struct

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
SOURCE = os.path.join(ROOT, 'public', 'models')
# isRealKind in src/ent/vehicleSpecs.ts
LATE = ('f150', 'outback', 'rav4')


def kinds():
    """every kind with a place on the shared picture sheets, which is every kind with a file"""
    with open(os.path.join(ROOT, 'src', 'ent', 'carsheet.json'), encoding='utf8') as fh: return list(json.load(fh)['at'])


def pack(names, name, out_dir):
    out = {'asset': {'version': '2.0', 'generator': 'tools/blender/farpack.py'}, 'scene': 0,
           'scenes': [{'name': 'Scene', 'nodes': []}], 'nodes': [], 'meshes': [], 'materials': [], 'accessors': [],
           'bufferViews': [], 'buffers': [{}]}
    blob = bytearray(); ext = set(); mat_at = {}; stats = {}
    for kind in names:
        path = next((p for p in (os.path.join(d, kind + '.glb') for d in (out_dir, SOURCE)) if os.path.exists(p)), None)
        if not path: continue
        with open(path, 'rb') as fh: data = fh.read()
        n = struct.unpack_from('<I', data, 12)[0]; g = json.loads(data[20:20 + n]); b0 = 20 + n + 8
        at = {x.get('name', ''): i for i, x in enumerate(g['nodes'])}
        lods = [i for i in range(3) if f'LOD{i}' in at]
        if not lods: continue
        keep = [f'LOD{lods[-1]}'] + sorted(k for k, i in at.items() if 'mesh' not in g['nodes'][i] and k.split('_')[0] in ('HEAD', 'TAIL', 'SEAT', 'BEACON'))
        views = {}; accs = {}; before = len(blob)

        def view(i):
            if i not in views:
                v = g['bufferViews'][i]; s = b0 + v.get('byteOffset', 0)
                while len(blob) % 4: blob.append(0)
                nv = {k: x for k, x in v.items() if k not in ('buffer', 'byteOffset')}
                nv['buffer'] = 0; nv['byteOffset'] = len(blob)
                blob.extend(data[s:s + v['byteLength']])
                views[i] = len(out['bufferViews']); out['bufferViews'].append(nv)
            return views[i]

        def acc(i):
            if i not in accs:
                a = dict(g['accessors'][i]); a['bufferView'] = view(a['bufferView'])
                accs[i] = len(out['accessors']); out['accessors'].append(a)
            return accs[i]

        def mat(i):
            m = g['materials'][i]; key = json.dumps(m, sort_keys=True)
            if key not in mat_at:
                mat_at[key] = len(out['materials']); out['materials'].append(m); ext.update(m.get('extensions', {}))
            return mat_at[key]

        for node_name in keep:
            src = g['nodes'][at[node_name]]
            node = {k: x for k, x in src.items() if k in ('translation', 'rotation', 'scale', 'matrix')}
            node['name'] = f'{kind}_{node_name}'
            if 'mesh' in src:
                prims = []
                for p in g['meshes'][src['mesh']]['primitives']:
                    q = {'attributes': {k: acc(i) for k, i in p['attributes'].items()}}
                    if 'indices' in p: q['indices'] = acc(p['indices'])
                    if 'material' in p: q['material'] = mat(p['material'])
                    if 'mode' in p: q['mode'] = p['mode']
                    prims.append(q)
                node['mesh'] = len(out['meshes']); out['meshes'].append({'name': f'{kind}_{node_name}', 'primitives': prims})
            out['scenes'][0]['nodes'].append(len(out['nodes'])); out['nodes'].append(node)
        stats[kind] = [keep[0], len(blob) - before]
    if not stats: return print('STATS', name, 'not written: none of', *names, 'has a file')
    while len(blob) % 4: blob.append(0)
    out['buffers'][0]['byteLength'] = len(blob)
    if ext: out['extensionsUsed'] = sorted(ext)
    js = json.dumps(out, separators=(',', ':')).encode('utf-8')
    js += b' ' * (-len(js) % 4)
    path = os.path.join(out_dir, name)
    with open(path, 'wb') as fh:
        fh.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        fh.write(struct.pack('<II', len(js), 0x4E4F534A)); fh.write(js)
        fh.write(struct.pack('<II', len(blob), 0x004E4942)); fh.write(bytes(blob))
    print('STATS ' + json.dumps({name: {'kB': round(os.path.getsize(path) / 1000), 'kinds': stats, 'mats': len(out['materials'])}}))


def write(out_dir=None):
    out_dir = out_dir or os.environ.get('CARS_OUT') or SOURCE; every = kinds()
    pack([k for k in every if k not in LATE], 'cars_far.glb', out_dir)
    pack([k for k in every if k in LATE], 'cars_far2.glb', out_dir)


if __name__ == '__main__': write()
