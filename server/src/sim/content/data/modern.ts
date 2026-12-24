/**
 * More of the modern world (the user, 2026-12-24: "add modern blocks, make the game beautiful"): facade
 * panels, fluted walls and hex tiles in 16 colours, painted front doors, light panels and light bars,
 * luxury floors and walls, and things for a modern house, a street, a gym, a games room and a rooftop.
 * All in the creative inventory's New tab (client/src/ui/creative), painted in code (voxel/textures.ts).
 *
 * As in data/paint.ts a colour is a tint (ids.ts TINT_PAINT + colour): 16 colours of a thing cost one
 * atlas tile. Shaped things are boxes (data/city.ts), their front to the player who placed them.
 *
 * Block ids (fixed: saves keep them):
 *   6288 + (material * 16 + colour) * 16 + k    MATERIALS: stairs k 0-7 (facing * 2 + top), slab 8, top slab 9,
 *                                               double slab 10, wall 11, block 12
 *   7056 + colour * 16 + facing * 4 + upper * 2 + open   the painted modern doors
 *   7312 + (kind * 16 + colour) * 4 + facing    KINDS (one that looks the same every way: facing 0 only)
 *   7824 + n                                    CUBES
 *   7864 + slot * 4 + facing                    THINGS (up to slot 80)
 */
import type { BlockData } from '../types.ts'
import { RENDER_SHAPE, TINT_PAINT } from '../ids.ts'
import { COLORS } from './building.ts'
import { turnFaces } from './city.ts'

const MATERIAL_BASE = 6288
const DOOR_BASE = 7056
const KIND_BASE = 7312
const CUBE_BASE = 7824
const THING_BASE = 7864

const cube = (t: string) => [t, t, t, t, t, t]
const shaped = { render: RENDER_SHAPE, opaque: false, lightOpacity: 0 }
const stone = { hardness: 1.5, tool: 'pickaxe' as const, sound: 'stone' as const }
const wood = { hardness: 2, tool: 'axe' as const, sound: 'wood' as const }
const metal = { hardness: 3, tool: 'pickaxe' as const, sound: 'stone' as const }
const glass = { hardness: 0.4, sound: 'glass' as const, loot: null }
const soft = { hardness: 0.8, sound: 'leaf' as const }
const leafy = { hardness: 0.2, sound: 'leaf' as const }
const paint = (c: number) => TINT_PAINT + c

// ------------------------------------------------------------ building materials in 16 colours

type Material = { block: string; prefix: string; texture: string; extra: Partial<BlockData>; wall: boolean }
const MATERIALS: Material[] = [
  // an office block's facade: smooth metal sheets with thin joints
  { block: 'metal_panel', prefix: 'metal_panel', texture: 'metal_panel', extra: metal, wall: true },
  // upright flutes: feature walls, bar fronts, columns
  { block: 'fluted_panel', prefix: 'fluted_panel', texture: 'fluted_panel', extra: wood, wall: false },
  // six-sided tiles for kitchens, baths and floors
  { block: 'hex_tiles', prefix: 'hex_tile', texture: 'hex_tiles', extra: stone, wall: false }
]

const materialBlocks = (): BlockData[] =>
  MATERIALS.flatMap((m, mi) =>
    COLORS.flatMap((c, ci): BlockData[] => {
      const at = MATERIAL_BASE + (mi * 16 + ci) * 16
      const pre = `${c}_${m.prefix}`
      const look = { faces: cube(m.texture), tint: paint(ci), ...m.extra, category: 'building' as const }
      const out: BlockData[] = [{ id: at + 12, name: `${c}_${m.block}`, ...look }]
      for (let facing = 0; facing < 4; facing++)
        for (let top = 0; top < 2; top++) out.push({ id: at + facing * 2 + top, name: `${pre}_stairs`, ...look, ...shaped, shape: { kind: 'stairs', facing, top: top === 1 } })
      out.push({ id: at + 8, name: `${pre}_slab`, ...look, ...shaped, shape: { kind: 'slab' }, merge: at + 10 })
      out.push({ id: at + 9, name: `${pre}_slab`, ...look, ...shaped, shape: { kind: 'slab', top: true }, merge: at + 10 })
      out.push({ id: at + 10, name: `${pre}_double_slab`, ...look, item: false, loot: null })
      if (m.wall) out.push({ id: at + 11, name: `${pre}_wall`, ...look, ...shaped, shape: { kind: 'wall' } })
      return out
    })
  )

/** a front door in 16 colours: a flat leaf, a tall strip of frosted glass, a long steel handle */
const doorBlocks = (): BlockData[] =>
  COLORS.flatMap((c, ci) => {
    const out: BlockData[] = []
    for (let facing = 0; facing < 4; facing++)
      for (let upper = 0; upper < 2; upper++)
        for (let open = 0; open < 2; open++) {
          const id = DOOR_BASE + ci * 16 + facing * 4 + upper * 2 + open
          out.push({
            id,
            name: `${c}_modern_door`,
            faces: cube(upper ? 'modern_door_top' : 'modern_door_bottom'),
            tint: paint(ci),
            ...shaped,
            ...wood,
            shape: { kind: 'door', facing, upper: upper === 1, open: open === 1 },
            toggle: open ? id - 1 : id + 1,
            partner: upper ? { dy: -1, id: id - 2 } : { dy: 1, id: id + 2 },
            ...(upper ? { item: false } : { support: 'solid' as const }),
            loot: null,
            category: 'building'
          })
        }
    return out
  })

// ------------------------------------------------------------ things (in 16 colours, and on their own)

/** faces for north: front (south); the sides (+x, then -x when it differs), top, back, bottom */
type Faces = { front: string; side: string; left?: string; top?: string; back?: string; bottom?: string }
type Look = {
  /** a texture for all of it, or per face; `tiles`: one per box */
  faces: string | Faces
  tiles?: string[]
  /** none: a whole block */
  boxes?: number[]
  collide?: number[]
  still?: boolean
  extra?: Partial<BlockData>
}
const northFaces = (f: string | Faces): string[] => {
  if (typeof f === 'string') return cube(f)
  const top = f.top ?? f.side
  return [f.side, f.left ?? f.side, top, f.bottom ?? top, f.front, f.back ?? f.side]
}
const lookBlocks = (at: number, name: string, k: Look, more: Partial<BlockData>): BlockData[] =>
  (k.still ? [0] : [0, 1, 2, 3]).map(
    (facing): BlockData => ({
      id: at + facing,
      name,
      faces: turnFaces(northFaces(k.faces), facing),
      ...(k.boxes ? { ...shaped, shape: { kind: 'boxes' as const, facing }, boxes: k.boxes } : {}),
      ...(k.tiles ? { boxTiles: k.tiles } : {}),
      ...(k.collide ? { collide: k.collide } : {}),
      category: 'misc',
      ...more,
      ...k.extra
    })
  )

/** a bicycle, a scooter: a flat picture of it on both sides, a handlebar across (its picture: rows 3..15) */
const BIKE = [7, 0, 0, 9, 13, 16, 3, 12, 12, 13, 14, 14]

type Kind = Look & { name: string; label?: string }
const KINDS: Kind[] = [
  // a glowing panel: ceilings, dance floors, signs, screens
  { name: 'led_panel', label: 'LED Panel', faces: 'led_panel', still: true, extra: { ...glass, light: 15, category: 'building' } },
  // a light bar along the top of the wall behind it (in a row: one long line of light)
  { name: 'light_bar', faces: 'led_tube', boxes: [0, 13, 0, 16, 16, 2], extra: { ...glass, light: 12, solid: false } },
  // hangs from the ceiling: a cord, a round shade, its bulb
  { name: 'pendant_light', faces: 'pendant_shade', tiles: ['charcoal', 'pendant_shade', 'pendant_shade', 'led_tube'], boxes: [7, 10, 7, 9, 16, 9, 5, 8, 5, 11, 10, 11, 3, 4, 3, 13, 8, 13, 6, 3, 6, 10, 4, 10], still: true, extra: { ...glass, light: 14, solid: false, support: 'ceiling' } },
  { name: 'gaming_chair', faces: 'gaming_fabric', tiles: ['charcoal', 'charcoal', 'charcoal', 'gaming_fabric', 'gaming_fabric', 'charcoal', 'charcoal'], boxes: [3, 0, 7, 13, 1, 9, 7, 0, 3, 9, 1, 13, 7, 1, 7, 9, 5, 9, 3, 5, 3, 13, 8, 13, 3, 8, 2, 13, 16, 4, 2, 9, 5, 3, 11, 11, 13, 9, 5, 14, 11, 11], collide: [3, 0, 3, 13, 8, 13, 3, 8, 2, 13, 16, 4], extra: { ...soft, sound: 'wood' } },
  { name: 'bar_stool', faces: 'fabric_top', tiles: ['charcoal', 'charcoal', 'fabric_top'], boxes: [5, 0, 5, 11, 1, 11, 7, 1, 7, 9, 10, 9, 4, 10, 4, 12, 13, 12], collide: [4, 0, 4, 12, 13, 12], still: true, extra: { ...soft, sound: 'wood' } },
  // by the pool: a striped mattress, its back raised
  { name: 'pool_lounger', faces: 'lounger', tiles: ['white_plastic', 'white_plastic', 'lounger', 'lounger', 'lounger'], boxes: [2, 0, 2, 4, 3, 14, 12, 0, 2, 14, 3, 14, 2, 3, 4, 14, 5, 16, 2, 5, 2, 14, 9, 5, 2, 9, 0, 14, 13, 3], collide: [2, 0, 4, 14, 5, 16, 2, 0, 0, 14, 13, 5], extra: soft },
  { name: 'bicycle', faces: { front: 'bike_edge', side: 'bike_side', left: 'bike_side_l', top: 'bike_top', back: 'bike_edge' }, boxes: BIKE, collide: [6, 0, 1, 10, 12, 15], extra: metal },
  // blinds at the back of the cell: hang them in front of a window
  { name: 'window_blinds', faces: 'blinds', boxes: [0, 0, 0, 16, 16, 1], extra: { ...soft, solid: false } }
]

const kindBlocks = (): BlockData[] =>
  KINDS.flatMap((k, ki) =>
    COLORS.flatMap((c, ci) =>
      lookBlocks(KIND_BASE + (ki * 16 + ci) * 4, `${c}_${k.name}`, k, {
        tint: paint(ci),
        ...(k.label ? { label: `${c.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ')} ${k.label}` } : {})
      })
    )
  )

/** whole blocks: [offset, name, texture, extra] */
const CUBES: [number, string, string, Partial<BlockData>][] = [
  [0, 'exposed_concrete', 'exposed_concrete', stone],
  [1, 'dark_wood_cladding', 'dark_wood_cladding', wood],
  [2, 'light_wood_slats', 'light_wood_slats', wood],
  [3, 'herringbone_floor', 'herringbone_floor', wood],
  [4, 'gold_vein_marble', 'gold_vein_marble', stone],
  [5, 'black_marble', 'black_marble', stone],
  [6, 'glass_bricks', 'glass_bricks', { ...glass, opaque: false, cullSame: true, lightOpacity: 0 }],
  [7, 'living_wall', 'living_wall', leafy],
  // a home's window lit from inside: opaque, so a tower of them costs no more than stone
  [8, 'lit_window', 'lit_window', { ...glass, hardness: 0.6, light: 8 }],
  [9, 'neon_grid_floor', 'neon_grid_floor', { ...glass, hardness: 0.6, light: 7 }],
  [10, 'carbon_fibre', 'carbon_fibre', metal],
  [11, 'solar_roof_tiles', 'solar_roof_tiles', metal],
  [12, 'roof_deck', 'roof_deck', wood],
  [13, 'pool_tiles', 'pool_tiles', stone],
  [14, 'brushed_steel', 'brushed_steel', metal],
  [15, 'gold_panel', 'gold_panel', metal],
  [16, 'acoustic_foam', 'acoustic_foam', soft],
  [17, 'tech_panel', 'tech_panel', { ...metal, light: 5 }],
  [18, 'hazard_stripes', 'hazard_stripes', metal],
  [19, 'tactile_paving', 'tactile_paving', stone],
  [20, 'ledger_stone', 'ledger_stone', stone],
  [21, 'grass_pavers', 'grass_pavers', stone]
]
const cubeBlocks = (): BlockData[] => CUBES.map(([o, name, t, extra]): BlockData => ({ id: CUBE_BASE + o, name, faces: cube(t), category: 'building', ...extra }))

type Thing = Look & { slot: number; name: string; label?: string }
const THINGS: Thing[] = [
  // ---- a modern house
  { slot: 0, name: 'modern_fireplace', faces: { front: 'fireplace_front', side: 'black_marble' }, boxes: [0, 0, 0, 16, 16, 8], extra: { ...stone, light: 14 } },
  { slot: 1, name: 'glass_coffee_table', faces: 'table_glass', tiles: ['table_glass', 'charcoal', 'charcoal'], boxes: [1, 6, 1, 15, 7, 15, 2, 0, 3, 4, 6, 13, 12, 0, 3, 14, 6, 13], collide: [1, 0, 1, 15, 7, 15], extra: glass },
  { slot: 2, name: 'floating_shelf', faces: 'light_wood_slats', tiles: ['light_wood_slats', 'book_row', 'charcoal'], boxes: [0, 5, 0, 16, 6, 6, 1, 6, 1, 10, 13, 5, 12, 6, 2, 14, 10, 4], extra: { ...wood, solid: false } },
  { slot: 3, name: 'aquarium', faces: { front: 'aquarium', side: 'aquarium', top: 'charcoal' }, still: true, extra: { ...glass, light: 9 } },
  { slot: 4, name: 'bathtub', faces: 'porcelain', tiles: ['tub_water', 'porcelain', 'porcelain', 'porcelain', 'porcelain', 'brushed_steel'], boxes: [2, 1, 3, 14, 7, 13, 0, 1, 1, 16, 10, 3, 0, 1, 13, 16, 10, 15, 0, 1, 3, 2, 10, 13, 14, 1, 3, 16, 10, 13, 7, 10, 1, 9, 13, 4], collide: [0, 0, 1, 16, 7, 15], extra: stone },
  { slot: 5, name: 'shower', faces: 'brushed_steel', tiles: ['porcelain', 'brushed_steel', 'shower_head'], boxes: [0, 0, 0, 16, 1, 16, 7, 1, 0, 9, 16, 1, 4, 14, 1, 12, 16, 9], collide: [0, 0, 0, 16, 1, 16], extra: metal },
  { slot: 6, name: 'bathroom_mirror', faces: { front: 'lit_mirror', side: 'white_plastic' }, boxes: [1, 1, 0, 15, 15, 1], extra: { ...glass, light: 7, solid: false } },
  { slot: 7, name: 'microwave', faces: { front: 'microwave_front', side: 'charcoal' }, boxes: [2, 0, 3, 14, 8, 13], extra: metal },
  { slot: 8, name: 'coffee_machine', faces: { front: 'coffee_front', side: 'charcoal' }, boxes: [4, 0, 3, 12, 2, 14, 4, 2, 3, 12, 13, 8, 4, 9, 8, 12, 13, 13], extra: metal },
  { slot: 9, name: 'range_hood', faces: { front: 'brushed_steel', side: 'brushed_steel', bottom: 'led_tube' }, boxes: [1, 0, 0, 15, 4, 13, 5, 4, 0, 11, 16, 7], extra: { ...metal, light: 8 } },
  { slot: 10, name: 'dishwasher', faces: { front: 'dishwasher_front', side: 'white_plastic', top: 'counter_top' }, boxes: [0, 0, 1, 16, 16, 16], extra: metal },
  { slot: 11, name: 'elevator_door', faces: { front: 'elevator_door', side: 'brushed_steel' }, boxes: [0, 0, 0, 16, 16, 3], extra: metal },
  // ---- games room and office
  { slot: 12, name: 'gaming_desk', faces: { front: 'desk_rgb', side: 'charcoal' }, boxes: [0, 12, 1, 16, 15, 15, 0, 0, 2, 2, 12, 14, 14, 0, 2, 16, 12, 14], extra: { ...metal, light: 5 } },
  { slot: 13, name: 'arcade_machine', faces: { front: 'arcade_front', side: 'arcade_side', top: 'arcade_top', back: 'charcoal' }, boxes: [2, 0, 1, 14, 8, 14, 2, 8, 1, 14, 9, 12, 2, 9, 1, 14, 16, 7], collide: [2, 0, 1, 14, 9, 14, 2, 9, 1, 14, 16, 7], extra: { ...metal, light: 9 } },
  { slot: 14, name: 'dj_booth', label: 'DJ Booth', faces: { front: 'dj_front', side: 'charcoal', top: 'dj_top' }, boxes: [0, 0, 2, 16, 14, 14], extra: { ...metal, light: 9 } },
  { slot: 15, name: 'speaker', faces: { front: 'speaker_front', side: 'charcoal' }, boxes: [3, 0, 4, 13, 16, 13], extra: wood },
  // screens side by side make one big one
  { slot: 16, name: 'video_wall', faces: { front: 'video_wall', side: 'charcoal' }, boxes: [0, 0, 0, 16, 16, 2], extra: { ...glass, light: 12 } },
  { slot: 17, name: 'server_rack', faces: { front: 'server_front', side: 'charcoal' }, extra: { ...metal, light: 5 } },
  // ---- gym
  { slot: 18, name: 'treadmill', faces: 'charcoal', tiles: ['treadmill_belt', 'charcoal', 'charcoal', 'tech_panel'], boxes: [3, 0, 0, 13, 3, 16, 3, 3, 1, 4, 13, 3, 12, 3, 1, 13, 13, 3, 3, 13, 1, 13, 16, 4], extra: metal },
  { slot: 19, name: 'weight_bench', faces: 'charcoal', tiles: ['charcoal', 'charcoal', 'brushed_steel', 'weight_plate', 'weight_plate', 'gaming_fabric', 'charcoal'], boxes: [4, 0, 2, 5, 11, 4, 11, 0, 2, 12, 11, 4, 0, 11, 2, 16, 12, 3, 0, 8, 1, 2, 15, 4, 14, 8, 1, 16, 15, 4, 6, 5, 4, 10, 7, 16, 7, 0, 6, 9, 5, 14], collide: [4, 0, 2, 12, 7, 16, 0, 8, 1, 16, 15, 4], extra: metal },
  // ---- rooftop, garden and pool
  { slot: 20, name: 'hot_tub', faces: { front: 'dark_wood_cladding', side: 'dark_wood_cladding', top: 'hot_tub_top' }, boxes: [0, 0, 0, 16, 13, 16], still: true, extra: { ...wood, light: 6 } },
  { slot: 21, name: 'modern_planter', faces: 'white_plastic', boxes: [3, 0, 3, 13, 8, 13], still: true, extra: { ...stone, cross: { texture: 'planter_grass', inset: 1, y0: 7, y1: 16 } } },
  { slot: 22, name: 'satellite_dish', faces: 'white_plastic', tiles: ['charcoal', 'dish', 'dish', 'dish', 'charcoal'], boxes: [7, 0, 6, 9, 8, 8, 4, 2, 8, 12, 16, 9, 2, 4, 8, 14, 14, 9, 1, 6, 8, 15, 12, 9, 7, 8, 9, 9, 10, 14], collide: [6, 0, 6, 10, 16, 9], extra: metal },
  { slot: 23, name: 'wind_turbine', faces: 'white_plastic', boxes: [7, 0, 6, 9, 7, 8, 6, 6, 4, 10, 10, 11, 7, 1, 10, 9, 15, 11, 1, 7, 10, 15, 9, 11], collide: [7, 0, 6, 9, 10, 8], extra: metal },
  // ---- street
  { slot: 24, name: 'ev_charger', label: 'EV Charger', faces: { front: 'ev_front', side: 'white_plastic' }, boxes: [4, 0, 5, 12, 16, 11], extra: { ...metal, light: 6 } },
  { slot: 25, name: 'electric_scooter', faces: { front: 'bike_edge', side: 'scooter_side', left: 'scooter_side_l', top: 'bike_top', back: 'bike_edge' }, boxes: BIKE, collide: [6, 0, 2, 10, 12, 15], extra: metal },
  { slot: 26, name: 'bus_shelter', faces: 'charcoal', tiles: ['shelter_glass', 'charcoal', 'light_wood_slats'], boxes: [0, 0, 0, 16, 14, 1, 0, 14, 0, 16, 16, 15, 0, 5, 1, 16, 6, 6], collide: [0, 0, 0, 16, 14, 1, 0, 14, 0, 16, 16, 15, 0, 5, 1, 16, 6, 6], extra: metal },
  // on a lamp post, or a few of them on top of each other
  { slot: 27, name: 'led_street_light', label: 'LED Street Light', faces: { front: 'charcoal', side: 'charcoal', bottom: 'led_tube' }, boxes: [7, 0, 2, 9, 13, 4, 6, 13, 1, 10, 15, 16], collide: [7, 0, 2, 9, 15, 4], extra: { ...metal, light: 15 } },
  { slot: 28, name: 'security_camera', faces: { front: 'camera_front', side: 'white_plastic' }, boxes: [6, 10, 0, 10, 14, 1, 7, 11, 1, 9, 13, 5, 6, 10, 5, 10, 14, 13], extra: { ...metal, solid: false } }
]
const thingBlocks = (): BlockData[] => THINGS.flatMap(t => lookBlocks(THING_BASE + t.slot * 4, t.name, t, t.label ? { label: t.label } : {}))

export const NEW_BLOCKS: BlockData[] = [...materialBlocks(), ...doorBlocks(), ...kindBlocks(), ...cubeBlocks(), ...thingBlocks()]

/** the creative inventory's New tab, in this order: whole blocks, things, then every colour of each kind */
export const NEW_ITEMS: string[] = [
  ...CUBES.map(c => c[1]),
  ...THINGS.map(t => t.name),
  ...KINDS.flatMap(k => COLORS.map(c => `${c}_${k.name}`)),
  ...COLORS.map(c => `${c}_modern_door`),
  ...MATERIALS.flatMap(m => [
    ...COLORS.map(c => `${c}_${m.block}`),
    ...COLORS.map(c => `${c}_${m.prefix}_stairs`),
    ...COLORS.map(c => `${c}_${m.prefix}_slab`),
    ...(m.wall ? COLORS.map(c => `${c}_${m.prefix}_wall`) : [])
  ])
]
