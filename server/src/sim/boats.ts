/**
 * Boats (the user, 2026-12-24: "put a boat in the inventory, so we can take it and float on the pond"): how
 * one floats, where one fits and how it moves. The simulation keeps them with the creatures (sim/mobs.ts
 * `boatTick`: one draw call for all of them, a rider like a cart's); the browser asks `boatSpot` too, before
 * it puts one down.
 *
 * A boat is a square for the land round it (BOAT_HALF each way, whichever way it points), so it can turn on
 * the spot in a narrow river. It floats on still and running water at any height; falling water is a wall
 * to it. On land it only shuffles along, enough to push it back in.
 */
import { BALANCE } from './content/data/balance.ts'
import { WATER_FALL, isWater, waterPush, waterTop } from './water.ts'

type BoatWorld = { getBlock(x: number, y: number, z: number): number; isSolid(x: number, y: number, z: number): boolean }
type Get = (x: number, y: number, z: number) => number

/** half the side of the square it takes up */
export const BOAT_HALF = 0.6
/** how deep its hull lies in the water (blocks): its floor stays dry (client/src/mobs/models.ts) */
export const BOAT_DRAFT = 0.2
/** where its rider's feet would be, from the hull's foot: sitting on the seat, legs out in front */
export const BOAT_SEAT = -0.3
const GRAVITY = 24

const floats = (id: number) => isWater(id) && id !== WATER_FALL

/** the height of the water a boat at height y has under it in block column (x, z) (-1: none to float on) */
export const waterline = (get: Get, x: number, y: number, z: number) => {
  let by = Math.floor(y + 0.5)
  if (!floats(get(x, by, z))) by--
  if (!floats(get(x, by, z))) return -1
  // under water it comes up
  for (let k = 0; k < 64 && floats(get(x, by + 1, z)); k++) by++
  return by + waterTop(get(x, by, z), false) / 16
}

/** nothing solid (nor falling water) where a boat at (x, y, z) would be */
export const boatFits = (w: BoatWorld, x: number, y: number, z: number) => {
  for (let k = 0; k < 4; k++) {
    const cx = Math.floor(x + (k & 1 ? BOAT_HALF : -BOAT_HALF))
    const cz = Math.floor(z + (k & 2 ? BOAT_HALF : -BOAT_HALF))
    const cy = Math.floor(y + 0.1)
    if (w.isSolid(cx, cy, cz) || w.isSolid(cx, Math.floor(y + 0.6), cz) || w.getBlock(cx, cy, cz) === WATER_FALL) return false
  }
  return true
}

/**
 * Where a boat put into cell (x, y, z) goes: afloat when there is water in it, else standing in it; a
 * little off the middle when the bank is close. null: no room.
 */
export const boatSpot = (w: BoatWorld, x: number, y: number, z: number): { x: number; y: number; z: number } | null => {
  if (w.isSolid(x, y, z)) return null
  const line = waterline((a, b, c) => w.getBlock(a, b, c), x, y, z)
  const at = line >= 0 ? line - BOAT_DRAFT : y
  for (const dx of [0, 0.12, -0.12])
    for (const dz of [0, 0.12, -0.12]) if (boatFits(w, x + 0.5 + dx, at, z + 0.5 + dz)) return { x: x + 0.5 + dx, y: at, z: z + 0.5 + dz }
  return null
}

/**
 * One step of a boat: it floats up or falls, turns its bow the way its rider pushes (`push`: a direction,
 * null: nobody rows) and gathers way, drifts with running water, and slides along what it runs into.
 * at: where it is and points (changed); v: its speed (changed).
 */
export const boatStep = (
  w: BoatWorld & { groundY(x: number, z: number, fromY: number): number },
  at: { x: number; y: number; z: number; ry: number },
  v: { vx: number; vy: number; vz: number },
  push: [number, number] | null,
  dt: number
) => {
  const T = BALANCE.boats
  const bx = Math.floor(at.x)
  const bz = Math.floor(at.z)
  const get: Get = (x, y, z) => w.getBlock(x, y, z)
  const line = waterline(get, bx, at.y, bz)
  const rest = line - BOAT_DRAFT
  const afloat = line >= 0 && at.y <= rest + 0.1
  if (afloat) {
    at.y += (rest - at.y) * Math.min(1, dt * 5)
    v.vy = 0
    const [px, pz] = waterPush(get, bx, Math.floor(line - 0.01), bz)
    v.vx += px * T.current * dt
    v.vz += pz * T.current * dt
  } else {
    const floor = Math.max(w.groundY(bx, bz, at.y + 0.5) + 1, line >= 0 ? rest : -1e9)
    v.vy -= GRAVITY * dt
    at.y = Math.max(floor, at.y + v.vy * dt)
    if (at.y <= floor) v.vy = 0
  }
  if (push) {
    let turn = Math.atan2(push[0], push[1]) - at.ry
    turn = Math.atan2(Math.sin(turn), Math.cos(turn))
    at.ry += Math.max(-T.turn * dt, Math.min(T.turn * dt, turn))
    // half the way until the bow points there
    const a = (afloat ? T.push : T.push * 0.5) * Math.max(0.5, Math.cos(turn)) * dt
    v.vx += push[0] * a
    v.vz += push[1] * a
  }
  const k = Math.exp(-(afloat ? T.drag : T.dragLand) * dt)
  v.vx *= k
  v.vz *= k
  if (Math.abs(v.vx) + Math.abs(v.vz) < 0.02) {
    v.vx = v.vz = 0
    return
  }
  const n = Math.max(1, Math.ceil((Math.hypot(v.vx, v.vz) * dt) / 0.4))
  const h = dt / n
  // (never over the edge of the world, where there is nothing at all below)
  const free = (x: number, z: number) => boatFits(w, x, at.y, z) && w.groundY(Math.floor(x), Math.floor(z), at.y + 0.5) >= 0
  for (let i = 0; i < n; i++) {
    // something solid where it already is (a block built into it, the bank it was pushed off): it may move out
    const caught = !boatFits(w, at.x, at.y, at.z)
    if (caught || free(at.x + v.vx * h, at.z)) at.x += v.vx * h
    else v.vx = 0
    if (caught || free(at.x, at.z + v.vz * h)) at.z += v.vz * h
    else v.vz = 0
  }
}
