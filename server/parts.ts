/** The rows of a read that must have all of them. A read that reached its limit can have left some out. */
export function allOf<T>(rows: readonly T[], limit: number): readonly T[] {
    if (rows.length >= limit) throw new Error(`a read reached its limit of ${limit} rows`)
    return rows
}

/** The server takes at most 100 values in one list of a filter. */
const MOST_IN_LIST = 100

export const partsOf = <T>(all: readonly T[]) =>
    Array.from({ length: Math.ceil(all.length / MOST_IN_LIST) }, (_, index) =>
        all.slice(index * MOST_IN_LIST, (index + 1) * MOST_IN_LIST)
    )
