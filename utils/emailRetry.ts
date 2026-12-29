const RETRY_DELAY_MS = 60 * 60 * 1000

export function afterFailure(now: Date, expiresAt?: Date | null): { status: 'pending' | 'dropped'; nextAttemptAt: Date } {
    const nextAttemptAt = new Date(now.getTime() + RETRY_DELAY_MS)
    return { status: expiresAt && nextAttemptAt > expiresAt ? 'dropped' : 'pending', nextAttemptAt }
}
