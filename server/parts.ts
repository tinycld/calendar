/** The server takes at most 100 values in one list of a filter. */
const MOST_IN_LIST = 100

export const partsOf = <T>(all: readonly T[]) =>
    Array.from({ length: Math.ceil(all.length / MOST_IN_LIST) }, (_, index) =>
        all.slice(index * MOST_IN_LIST, (index + 1) * MOST_IN_LIST)
    )
