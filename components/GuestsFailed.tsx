import { Text } from 'react-native'

export function GuestsFailed({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text role="alert" className="text-sm text-foreground">
            The guests did not load.
        </Text>
    )
}
