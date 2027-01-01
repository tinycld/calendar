import { usePackage } from '@ferrobase/client/react'
import { type DragContext, useDragGesture } from '@tinycld/core/client/lib/gestures'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { moveEvent, pxToDayDelta, resizeEnd } from '../lib/drag-math'
import { LONG_PRESS_MS, pressOpens, TOUCH_THRESHOLD } from '../lib/drag-touch'
import { showWriteError } from '../lib/show-write-error'
import schema from '../schema'

const IS_NATIVE = Platform.OS !== 'web'

interface DragTarget {
    eventId: string
    /** The key of the block, which the grid gets while a finger drags it */
    itemKey: string
    onDragging: (itemKey: string | null) => void
    /** A tap in the phone app, where the drag takes the touch */
    onTap: (point: { x: number; y: number }) => void
    start: Date
    end: Date
    hourHeight: number
    columnIndex: number
    columnCount: number
    /** Reads the width of a day column. A function: the width comes after the first render */
    columnWidth: () => number
    isDisabled: boolean
}

/** Where the dragged block is, as pixels from its place */
interface Offset {
    x: number
    y: number
    height: number
}

type Mode = 'move' | 'resize'

const minutes = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 60_000

const minutesOfDay = (date: Date) => date.getHours() * 60 + date.getMinutes()

/** A drag of a block of the time grid: the block moves the event, and its lower edge changes the end. */
export function useEventDrag(target: DragTarget) {
    const events = usePackage('calendar').collection(schema.events)
    const [offset, setOffset] = useState<Offset | null>(null)
    // Not `wasDragged` of the gesture: that stays until the next press on the same handle, and the edge is another one
    const hasDragged = useRef(false)
    // A refusal takes the change back, and `showWriteError` tells the user what did not occur
    const save = useMutation({
        mutationFn: function* ({
            times,
        }: {
            mode: Mode
            times: { start?: number; ends?: number }
        }) {
            yield events.update(target.eventId, draft => {
                Object.assign(draft, times)
            })
        },
        onError: (error, { mode }) => showWriteError(mode, null)(error),
    })

    const { start, end, hourHeight, columnIndex, columnCount, columnWidth } = target

    const dragged = (mode: Mode, { deltaX, deltaY }: DragContext) => {
        if (mode === 'resize') {
            return { start, end: resizeEnd({ start, end, hourHeight, deltaPx: deltaY }), days: 0 }
        }
        // Not out of the days on the screen
        const wanted = columnIndex + pxToDayDelta(deltaX, columnWidth())
        const days = Math.max(0, Math.min(columnCount - 1, wanted)) - columnIndex
        return {
            ...moveEvent({ start, end, hourHeight, deltaPxY: deltaY, deltaDays: days }),
            days,
        }
    }

    const show = (mode: Mode, context: DragContext) => {
        const next = dragged(mode, context)
        const moved = minutesOfDay(next.start) - minutesOfDay(start)
        const longer = minutes(next.start, next.end) - minutes(start, end)
        setOffset({
            x: next.days * columnWidth(),
            y: (moved / 60) * hourHeight,
            height: (longer / 60) * hourHeight,
        })
    }

    // Only in the phone app: there a scroll view takes a finger that moves, and on the web a mouse scrolls nothing
    const { itemKey, onDragging } = target
    const isHolding = useRef(false)
    const hold = (isHeld: boolean) => {
        if (!IS_NATIVE) return
        isHolding.current = isHeld
        onDragging(isHeld ? itemKey : null)
    }
    // A block can go during a drag, and the grid must scroll again then
    useEffect(
        () => () => {
            if (isHolding.current) onDragging(null)
        },
        [onDragging]
    )

    const drop = (mode: Mode, context: DragContext) => {
        hold(false)
        setOffset(null)
        hasDragged.current = true
        const next = dragged(mode, context)
        const times = {
            ...(next.start.getTime() !== start.getTime() && { start: next.start.getTime() }),
            ...(next.end.getTime() !== end.getTime() && { ends: next.end.getTime() }),
        }
        if (Object.keys(times).length > 0) save.mutate({ mode, times })
    }

    const gestureOf = (mode: Mode) => ({
        disabled: target.isDisabled,
        longPressMs: LONG_PRESS_MS,
        threshold: IS_NATIVE ? TOUCH_THRESHOLD : undefined,
        measureTarget: false,
        // Also with no move: after a long press, the block shows that it is held
        onDragStart: (context: DragContext) => {
            hold(true)
            show(mode, context)
            return true
        },
        onDragMove: (context: DragContext) => show(mode, context),
        onDragEnd: (context: DragContext) => drop(mode, context),
        // A scroll of the browser takes the pointer: nothing is dropped
        onDragCancel: () => {
            hold(false)
            setOffset(null)
        },
        onTap: ({ pointer }: DragContext) => target.onTap(pointer),
    })
    const move = useDragGesture(gestureOf('move'))
    const resize = useDragGesture(gestureOf('resize'))

    return {
        offset,
        moveHandlers: move.handlers,
        resizeHandlers: resize.handlers,
        /** Call it when a press starts */
        startPress: () => {
            hasDragged.current = false
        },
        /** False for the press that ends a drag, which opens nothing */
        pressOpens: () => pressOpens(IS_NATIVE, hasDragged.current),
    }
}
