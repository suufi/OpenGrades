import nodemailer from 'nodemailer'

const FROM = 'OpenGrades <opengrades@mit.edu>'

const transport = nodemailer.createTransport({
    host: 'outgoing.mit.edu',
    port: 25,
    secure: false,
    requireTLS: true,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,

    socketTimeout: 5 * 60_000,
})

export interface EmailMessage {
    to: string
    subject: string
    text: string
    html?: string
    headers?: Record<string, string>
}

export async function sendEmail(message: EmailMessage): Promise<void> {
    await transport.sendMail({ ...message, from: FROM, replyTo: FROM })
}
