/**
 * Display helpers for registrar (Data Warehouse) fields on classes.
 * Shared by the web and mobile apps.
 */

/** One meeting of a section: when it meets, and the room it meets in. */
export interface ScheduleMeeting {
  /** "MWF 11:00", "M 7:00 PM", or "TBA" when the registrar hasn't scheduled it. */
  time: string
  /** Room as the registrar writes it ("26-100"), or null for TBA. */
  place: string | null
  /** Building number parsed out of `place` ("26"), or null when it isn't one. */
  building: string | null
}

const BUILDING_RE = /^(?:NW|NE|N|W|E)?\d{1,2}[A-Z]{0,3}$/

export function buildingFromPlace(place: string | null | undefined): string | null {
  if (!place) return null
  const ref = place.trim().toUpperCase().split('-')[0]
  return BUILDING_RE.test(ref) ? ref : null
}

export function parseScheduleForDisplay(schedule: string | null | undefined): Array<{
  type: string
  meetings: ScheduleMeeting[]
}> {
  if (!schedule) return []
  const out: Array<{ type: string; meetings: ScheduleMeeting[] }> = []
  for (const section of schedule.split(';')) {
    const [type, ...meetings] = section.split(',')
    if (!type || meetings.length === 0) continue
    const parsed: ScheduleMeeting[] = []
    for (const meeting of meetings) {
      if (meeting === 'TBA') {
        if (!parsed.some((m) => m.time === 'TBA')) {
          parsed.push({ time: 'TBA', place: null, building: null })
        }
        continue
      }
      const [place, days, eveningFlag, time] = meeting.split('/')
      if (!place || !days || time === undefined) continue
      const prettyTime = time.replace(/\./g, ':')
      const pmSuffix = eveningFlag === '1' && !/pm/i.test(time) ? ' PM' : ''
      parsed.push({
        time: `${days} ${prettyTime}${pmSuffix}`,
        place,
        building: buildingFromPlace(place),
      })
    }
    if (parsed.length) out.push({ type, meetings: parsed })
  }
  return out
}
export function formatScheduleForDisplay(schedule: string | null | undefined): Array<{
  type: string
  meetings: string[]
}> {
  return parseScheduleForDisplay(schedule).map(({ type, meetings }) => ({
    type,
    meetings: meetings.map((m) => (m.place ? `${m.time} (${m.place})` : m.time)),
  }))
}

/** Short human label for a non-full-term TERM_DURATION; null for full-term/unknown. */
export function termDurationLabel(termDuration: string | null | undefined): string | null {
  switch (termDuration) {
    case 'First Half Term Subject': return 'First half of term'
    case 'Second Half Term Subject': return 'Second half of term'
    case 'Partial Term Subject': return 'Partial term'
    default: return null
  }
}
