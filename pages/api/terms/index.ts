import type { NextApiResponse } from 'next'
import { z } from 'zod'
import User from '@/models/User'
import { withApiLogger } from '@/utils/apiLogger'
import { AuthenticatedRequest, getUserFromRequest } from '@/utils/authMiddleware'
import { isMitTermCode } from '@/utils/formatTerm'
import mongoConnection from '@/utils/mongoConnection'
import { loadRegistrarCalendar } from '@/utils/registrarCalendar'
import { getAutomationMode, isAutomatedTerm, openTerm, undoTerm } from '@/utils/termAutomation'
import { mongoTermStore } from '@/utils/termStore'
import { allowedActions, countUndoClasses, summarizeTerms } from '@/utils/termSummary'

const actionSchema = z.object({
  term: z.string().refine((term) => isMitTermCode(term) && isAutomatedTerm(term), 'This term is not managed here.'),
  action: z.enum(['open', 'hold', 'release', 'undo']),
})

async function handler(req: AuthenticatedRequest, res: NextApiResponse) {
  await mongoConnection()

  const user = await getUserFromRequest(req, res)
  if (!user) {
    return res.status(401).json({ success: false, message: 'Authentication required.' })
  }

  const userDoc = await User.findOne({ email: user.email?.toLowerCase() }).select('trustLevel kerb').lean()
  if (!userDoc || (userDoc.trustLevel ?? 0) < 2) {
    return res.status(403).json({ success: false, message: 'Admin access required.' })
  }

  const mode = getAutomationMode(process.env.TERM_AUTOMATION)

  switch (req.method) {
    case 'GET': {
      const terms = await summarizeTerms(mongoTermStore, new Date(), async () => (await loadRegistrarCalendar()).events)
      return res.status(200).json({ success: true, data: { mode, terms } })
    }

    case 'POST': {
      const parsed = actionSchema.safeParse(req.body)
      if (!parsed.success) {
        return res.status(400).json({ success: false, message: parsed.error.issues[0].message })
      }

      const { term, action } = parsed.data
      const record = (await mongoTermStore.loadTerms()).find((r) => r.term === term)
      if (!allowedActions({ status: record?.status ?? 'waiting', undoClasses: countUndoClasses(record) }).includes(action)) {
        return res.status(409).json({ success: false, message: 'This term has changed. Reload and try again.' })
      }

      let changed = 0
      if (action === 'open') {
        const store = mode === 'off' ? { ...mongoTermStore, queueOwnerEmail: async () => {} } : mongoTermStore
        changed = await openTerm(store, term, userDoc.kerb)
      } else if (action === 'undo') {
        changed = await undoTerm(mongoTermStore, term)
      } else {
        await mongoTermStore.setStatus(term, action === 'hold' ? 'held' : 'waiting')
      }
      return res.status(200).json({ success: true, data: { changed } })
    }

    default:
      res.setHeader('Allow', 'GET, POST')
      return res.status(405).json({ success: false, message: 'Method not allowed.' })
  }
}

export default withApiLogger(handler)
