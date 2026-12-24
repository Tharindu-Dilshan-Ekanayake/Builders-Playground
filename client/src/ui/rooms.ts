/**
 * Ways into a room kept or given outside the title page: the room an invite link opened the game for, and
 * the private room a player made before the title page kept a list of them (its code, for each identity).
 */
import { boxity } from '../bloxity'
import { parseWorldCode } from '../network/api'

/** the private room made here before 2026-12-24 ("W05-7KQ"; '' : none), so that it stays in the list */
export const oldPrivateRoom = () => {
  try {
    const v = localStorage.getItem(`minebuild.myRoom:${boxity.getUser()?._id ?? 'guest'}`) ?? ''
    return parseWorldCode(v)?.invite ? v : ''
  } catch {
    return ''
  }
}
export const forgetOldPrivateRoom = () => {
  try {
    localStorage.removeItem(`minebuild.myRoom:${boxity.getUser()?._id ?? 'guest'}`)
  } catch {
    /* no storage */
  }
}

/** the page was opened for a room (an invite link, Boxity's Join button): it goes straight there, past the title */
export const openedForRoom = () => !!linkedRoom() || !!new URLSearchParams(location.search).get('roomId')

/** the room an invite link opened the game for (?join=W05-7KQ, or ?ref= from Boxity's link); null none */
export const linkedRoom = () => {
  const q = new URLSearchParams(location.search)
  for (const key of ['join', 'ref']) {
    const code = parseWorldCode(q.get(key) ?? '')
    if (code?.invite) return code
  }
  return null
}
