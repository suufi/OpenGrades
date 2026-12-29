import { Alert, Button, Container, Stack, Text, Title } from '@mantine/core'
import { NextPage } from 'next'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { useState } from 'react'

type Status = 'ready' | 'saving' | 'done' | 'badLink' | 'failed'

const UnsubscribePage: NextPage = () => {
    const { isReady, query } = useRouter()
    const [status, setStatus] = useState<Status>('ready')

    const unsubscribe = async () => {
        setStatus('saving')
        try {
            const res = await fetch(`/api/email/unsubscribe?u=${encodeURIComponent(String(query.u))}`, { method: 'POST' })
            setStatus(res.ok ? 'done' : res.status === 400 ? 'badLink' : 'failed')
        } catch {
            setStatus('failed')
        }
    }

    const badLink = status === 'badLink' || (isReady && !query.u)

    return (
        <Container size="xs" py="xl">
            <Head>
                <title>Unsubscribe - MIT OpenGrades</title>
                <meta name="robots" content="noindex" />
            </Head>

            {status === 'done' ? (
                <Stack role="status">
                    <Title order={2}>You&apos;re unsubscribed.</Title>
                    <Text>Changed your mind? Turn on &ldquo;Receive general platform emails&rdquo; in Edit Profile.</Text>
                </Stack>
            ) : badLink ? (
                <Stack role="status">
                    <Title order={2}>This link doesn&apos;t work.</Title>
                    <Text>To stop emails, sign in and turn off &ldquo;Receive general platform emails&rdquo; in Edit Profile.</Text>
                </Stack>
            ) : (
                <Stack align="flex-start">
                    <Title order={2}>Unsubscribe from OpenGrades emails?</Title>
                    <Text>You&apos;ll stop getting updates and announcements. Your account stays as it is.</Text>
                    {status === 'failed' && <Alert color="red" role="alert">Something went wrong. Please try again.</Alert>}
                    <Button onClick={unsubscribe} loading={status === 'saving'} disabled={!isReady}>Unsubscribe</Button>
                </Stack>
            )}
        </Container>
    )
}

export default UnsubscribePage
