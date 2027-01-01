import { useEffect, useRef } from 'react'

/**
 * Goes back one time, after the render that turned a leave question off: a move from the answer of a save would still
 * meet the question.
 */
export function GoBack({ isVisible, onBack }: { isVisible: boolean; onBack: () => void }) {
    const hasGone = useRef(false)
    useEffect(() => {
        if (!isVisible || hasGone.current) return
        hasGone.current = true
        onBack()
    }, [isVisible, onBack])
    return null
}
