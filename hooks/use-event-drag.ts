import { usePackage } from '@ferrobase/client/react'
import { type DragContext, useDragGesture } from '@tinycld/core/client/lib/gestures'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useRef, useState } from 'react'
import { moveEvent, pxToDayDelta, resizeEnd } from '../lib/drag-math'
import schema from '../schema'

/** As the handle of a list: long enough that a scroll is no drag. The web needs none */
const LONG_PRESS_MS = 250

interface DragTarget {
    eventId: string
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
    // A refusal takes the change back, and shows the message of the server
    const save = useMutation({
        mutationFn: function* (times: { start?: number; ends?: number }) {
            yield events.update(target.eventId, draft => {
                Object.assign(draft, times)
            })
        },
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

    const drop = (mode: Mode, context: DragContext) => {
        setOffset(null)
        hasDragged.current = true
        const next = dragged(mode, context)
        const times = {
            ...(next.start.getTime() !== start.getTime() && { start: next.start.getTime() }),
            ...(next.end.getTime() !== end.getTime() && { ends: next.end.getTime() }),
        }
        if (Object.keys(times).length > 0) save.mutate(times)
    }

    const gestureOf = (mode: Mode) => ({
        disabled: target.isDisabled,
        longPressMs: LONG_PRESS_MS,
        measureTarget: false,
        onDragMove: (context: DragContext) => show(mode, context),
        onDragEnd: (context: DragContext) => drop(mode, context),
        // A scroll of the browser takes the pointer: nothing is dropped
        onDragCancel: () => setOffset(null),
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
        /** True for the press that ends a drag, which opens nothing */
        endsDrag: () => hasDragged.current,
    }
}
