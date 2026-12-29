import type { NextApiRequest, NextApiResponse } from 'next'
import User from '@/models/User'
import { withApiLogger } from '@/utils/apiLogger'
import mongoConnection from '@/utils/mongoConnection'
import { readUnsubscribeToken } from '@/utils/unsubscribeToken'

async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { u: token } = req.query

  if (req.method === 'GET') {
    res.redirect(302, typeof token === 'string' ? `/unsubscribe?u=${encodeURIComponent(token)}` : '/unsubscribe')
    return
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ success: false, message: 'Method not allowed.' })
  }

  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) return res.status(500).json({ success: false, message: 'Unsubscribing is not set up.' })

  const userId = typeof token === 'string' ? readUnsubscribeToken(token, secret) : null
  if (!userId) return res.status(400).json({ success: false, message: 'This link is not valid.' })

  await mongoConnection()
  await User.updateOne({ _id: userId }, { $set: { emailOptIn: false } })
  return res.status(200).json({ success: true })
}

export default withApiLogger(handler)
