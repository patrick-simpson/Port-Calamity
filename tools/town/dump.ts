// Prints the town's plan as JSON: lots, businesses, roads, parking places. Bundled and run by lib.mjs against any checkout (GAME is its src folder).
import { CityPlan } from 'GAME/world/plan';
import { mainlandLots, RESERVED } from 'GAME/world/mainlandBuildings';
import { places } from 'GAME/world/business';

const plan: any = new (CityPlan as any)(), G = plan.streets, r2 = (v: number): number => Math.round(v * 1000) / 1000;
const lots = mainlandLots(plan).map((l: any) => ({ rect: l.rect, block: l.block, district: l.district, face: l.face, interior: l.interior, ori: l.ori, osm: l.osm, gone: l.gone, added: l.added }));
const out = {
  lots,
  island: plan.lots.map((l: any) => ({ rect: l.rect, block: l.block, district: l.district, face: l.face, interior: l.interior })),
  places: places(plan).map((p: any) => ({ id: p.id, name: p.name, cat: p.cat, x: p.x, z: p.z, nx: p.nx, nz: p.nz, wx: p.wx, wz: p.wz, placed: p.placed, open: p.open, sign: p.sign, at: p.at })),
  nodes: G.nodes.map((n: any) => ({ id: n.id, x: n.x, z: n.z, control: n.control, land: n.land, edges: n.edges })),
  edges: G.edges.map((e: any) => ({ id: e.id, a: e.a, b: e.b, name: e.name, kind: e.kind, hw: e.hw, len: e.len, oneWay: !!e.oneWay, divided: !!e.divided, deck: !!e.deck, stage: e.stage, pts: Array.from(G.edgePts(e) as number[]).map(r2) })),
  gridEdges: plan.edges.map((e: any) => ({ id: e.id, a: e.a, b: e.b, kind: e.kind, name: e.name })),
  parking: G.parking.map((p: any) => [r2(p.x), r2(p.z), r2(p.h)]),
  parkingOld: [...plan.parking, ...plan.mainlandParking].map((p: any) => [r2(p.x), r2(p.z), r2(p.h)]),
  reserved: RESERVED,
};
process.stdout.write(JSON.stringify(out), () => process.exit(0));
