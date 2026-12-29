import OutboundEmail from '@/models/OutboundEmail'
import { afterFailure } from '@/utils/emailRetry'
import { sendEmail, type EmailMessage } from '@/utils/mailer'
import { getWelcomeMode } from '@/utils/welcomeEmail'

// A sending claim older than this is presumed crashed and retried
const STALE_CLAIM_MS = 10 * 60 * 1000

function isDuplicateKey(error: unknown): boolean {
    return (error as { code?: number } | null)?.code === 11000
}

/** Saves an email to be sent by the scheduler; duplicate keys are ignored. */
export async function queueEmail({ key, expiresAt, ...message }: EmailMessage & { key: string; expiresAt?: Date }): Promise<void> {
    try {
        await OutboundEmail.updateOne(
            { _id: key },
            { $setOnInsert: { ...message, expiresAt, status: 'pending', attempts: 0, nextAttemptAt: new Date() } },
            { upsert: true }
        )
    } catch (error) {
        if (!isDuplicateKey(error)) throw error
    }
}

export async function processOutbox(now: Date = new Date()): Promise<void> {
    const allowed = getWelcomeMode(process.env.WELCOME_EMAIL) === 'on' ? {} : { _id: { $not: /^welcome:/ } }

    await OutboundEmail.updateMany(
        { status: 'sending', claimedAt: { $lt: new Date(now.getTime() - STALE_CLAIM_MS) } },
        { $set: { status: 'pending' }, $unset: { claimedAt: 1 } }
    )

    for (;;) {
        const email = await OutboundEmail.findOneAndUpdate(
            { ...allowed, status: 'pending', nextAttemptAt: { $lte: now } },
            { $set: { status: 'sending', claimedAt: now }, $inc: { attempts: 1 } },
            { sort: { nextAttemptAt: 1 }, returnDocument: 'after' }
        ).lean()
        if (!email) return

        if (email.expiresAt && email.expiresAt < now) {
            await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'dropped' } })
            continue
        }

        try {
            const { to, subject, text, html, headers } = email
            await sendEmail({ to, subject, text, html, headers })
        } catch (error) {
            console.error(`Error sending email ${email._id}:`, error)
            await OutboundEmail.updateOne(
                { _id: email._id },
                { $set: { ...afterFailure(now, email.expiresAt), lastError: error instanceof Error ? error.message : String(error) } }
            )
            // The mail server may be down. The next tick tries the next email.
            return
        }

        await OutboundEmail.updateOne({ _id: email._id }, { $set: { status: 'sent', sentAt: now, lastError: null } })
    }
}
