// What a drag and a press of the time grid need for a finger or a mouse

/** As the handle of a list of core: long enough that a swipe is a scroll. The web needs none */
export const LONG_PRESS_MS = 250

/** A finger that rests moves some pixels */
export const TOUCH_THRESHOLD = 10

const MOUSE_EDGE = 8
const FINGER_EDGE = 16

/** The height of the lower edge of a block, which a drag takes to change the end. */
export const edgeHeight = (blockHeight: number, isTouch: boolean) =>
    isTouch ? Math.min(FINGER_EDGE, Math.round(blockHeight / 3)) : MOUSE_EDGE

/** A point of the page */
export interface PressPlace {
    x: number
    y: number
}

/**
 * True when a press did not move from its press-in: a swipe is no press. With no scroll in its direction, nothing else
 * ends the press of a swipe. A key has no place.
 */
export function isStillPress(from: PressPlace | undefined, to: PressPlace | undefined) {
    if (!from || !to) return true
    return Math.abs(to.x - from.x) <= TOUCH_THRESHOLD && Math.abs(to.y - from.y) <= TOUCH_THRESHOLD
}

/**
 * True when a press of the button of a block opens the event. With a mouse, the click that ends a drag opens nothing. In
 * the phone app the drag takes each touch and tells a tap by itself, so a press there is one of a screen reader.
 */
export const pressOpens = (isNative: boolean, endsDrag: boolean) => isNative || !endsDrag
