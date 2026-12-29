import { Badge, Button, Card, Divider, Group, Skeleton, Stack, Text, Title } from '@mantine/core'
import { openConfirmModal } from '@mantine/modals'
import { showNotification } from '@mantine/notifications'
import { IconCalendarEvent } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'

import type { AutomationMode } from '@/utils/termAutomation'
import { allowedActions, type TermAction, type TermSummary } from '@/utils/termSummary'

import { useTerms } from './adminHealth'

const MODE_TEXT: Record<AutomationMode, string> = {
    on: 'A term opens for reviews the day after its classes end, if its class count looks right.',
    report: 'Report only: you get the emails, but terms don\'t open by themselves yet.',
    off: 'Automatic opening is off. Terms only open when you open them.',
}

const ACTION_LABELS: Record<TermAction, string> = {
    open: 'Open now',
    hold: 'Hold',
    release: 'Release',
    undo: 'Undo',
}

const classCount = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'class' : 'classes'}`

function formatDay(isoDate: string) {
    return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function statusBadge({ status, check }: TermSummary) {
    if (status === 'open') return { color: 'teal', label: 'Open' }
    if (status === 'held') return { color: 'gray', label: 'Held' }
    return check.ok ? { color: 'blue', label: 'Ready' } : { color: 'yellow', label: 'Not ready' }
}

function describe({ status, check, openClasses }: TermSummary) {
    if (status === 'open') return `${classCount(openClasses)} open`
    return `${classCount(check.offered)} (${check.lastYear.toLocaleString()} last year)`
}

function confirmation(action: TermAction, { label, check, closedClasses, undoClasses }: TermSummary) {
    if (action === 'open') {
        return {
            title: `Open ${label} for reviews?`,
            message: `This opens ${classCount(closedClasses)}. ${check.ok
                ? 'You can undo it.'
                : `Last year had ${classCount(check.lastYear)}, so some may be missing. You can undo it.`}`,
            confirm: 'Open now',
        }
    }
    return {
        title: `Undo opening ${label}?`,
        message: `This closes the ${classCount(undoClasses)} that opening it opened, and holds the term. Reviews already written are kept.`,
        confirm: 'Undo',
    }
}

export function TermsSection({ onChanged }: { onChanged: () => void }) {
    const terms = useTerms()

    const act = useMutation({
        mutationFn: async ({ term, action }: { term: TermSummary; action: TermAction }) => {
            const res = await fetch('/api/terms', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ term: term.term, action }),
            })
            const body = await res.json()
            if (!res.ok || !body.success) throw new Error(body.message || 'Request failed')
            return body.data.changed as number
        },
        onSuccess: (changed, { term, action }) => {
            const messages: Record<TermAction, string> = {
                open: `Opened ${classCount(changed)}.`,
                undo: `Closed ${classCount(changed)}.`,
                hold: 'It won\'t open by itself.',
                release: 'It can open by itself again.',
            }
            showNotification({ title: term.label, message: messages[action], color: 'green' })
            onChanged()
        },
        onError: (error, { term }) => {
            showNotification({ title: `Something went wrong with ${term.label}`, message: `${error.message} Check its status before trying again.`, color: 'red' })
        },
        onSettled: () => terms.refetch(),
    })

    const start = (term: TermSummary, action: TermAction) => {
        if (action === 'hold' || action === 'release') {
            act.mutate({ term, action })
            return
        }
        const { title, message, confirm } = confirmation(action, term)
        openConfirmModal({
            title,
            children: <Text size="sm">{message}</Text>,
            labels: { confirm, cancel: 'Cancel' },
            confirmProps: { color: action === 'undo' ? 'red' : undefined },
            onConfirm: () => act.mutate({ term, action }),
        })
    }

    return (
        <Card>
            <Stack gap="sm">
                <Group gap="xs">
                    <IconCalendarEvent size={18} />
                    <Title order={4}>Terms</Title>
                </Group>
                {terms.isPending && <Skeleton height={20} width="50%" />}
                {terms.isError && (
                    <Group gap="sm">
                        <Text size="sm" c="red">Couldn&apos;t load terms: {terms.error.message}</Text>
                        <Button size="xs" variant="light" onClick={() => terms.refetch()}>Retry</Button>
                    </Group>
                )}
                {terms.data && (
                    <>
                        <Text size="sm" c="dimmed">{MODE_TEXT[terms.data.mode]}</Text>
                        {terms.data.terms.map((term, i) => {
                            const badge = statusBadge(term)
                            return (
                                <Stack key={term.term} gap="sm">
                                    {i > 0 && <Divider />}
                                    <Group justify="space-between" gap="sm">
                                        <Group gap="sm">
                                            <Text size="sm" fw={600} w={90}>{term.label}</Text>
                                            <Badge color={badge.color} variant="light" w={90}>{badge.label}</Badge>
                                            <Text size="sm">{describe(term)}</Text>
                                            {term.status === 'waiting' && (
                                                <Text size="sm" c="dimmed">
                                                    {term.opensOn
                                                        ? `${terms.data.mode === 'on' && term.check.ok ? 'opens' : 'due'} ${formatDay(term.opensOn)}`
                                                        : 'no end date yet'}
                                                </Text>
                                            )}
                                        </Group>
                                        {term.automated && (
                                            <Group gap="xs">
                                                {allowedActions(term).map((action) => (
                                                    <Button
                                                        key={action}
                                                        size="xs"
                                                        variant={action === 'open' ? 'light' : 'default'}
                                                        disabled={act.isPending}
                                                        loading={act.isPending && act.variables.term.term === term.term && act.variables.action === action}
                                                        aria-label={`${ACTION_LABELS[action]}: ${term.label}`}
                                                        onClick={() => start(term, action)}
                                                    >
                                                        {ACTION_LABELS[action]}
                                                    </Button>
                                                ))}
                                            </Group>
                                        )}
                                    </Group>
                                </Stack>
                            )
                        })}
                    </>
                )}
            </Stack>
        </Card>
    )
}
