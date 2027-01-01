import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { Text, View } from 'react-native'

export function PersonalCalendarProblem({
    isVisible,
    onRetry,
}: {
    isVisible: boolean
    onRetry: () => void
}) {
    if (!isVisible) return null
    return (
        <View className="flex-row flex-wrap items-center gap-3 border-b border-border bg-surface-secondary px-4 py-2">
            <Text role="alert" className="text-sm text-foreground">
                Your calendar was not made.
            </Text>
            <Button variant="outline" size="sm" onPress={onRetry}>
                <ButtonText>Try again</ButtonText>
            </Button>
        </View>
    )
}
