import type { NextApiRequest, NextApiResponse } from 'next'
import mongoConnection from '@/utils/mongoConnection'
import { getUserFromRequest } from '@/utils/authMiddleware'
import User from '@/models/User'
import ClassReview from '@/models/ClassReview'
import Class from '@/models/Class'
import { compareTermsLatest, formatTermDisplay } from '@/utils/formatTerm'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed' })
  }

  await mongoConnection()
  const user = await getUserFromRequest(req, res)
  if (!user?.email) {
    return res.status(403).json({ success: false, message: 'Please sign in.' })
  }

  const subjectNumber = req.query.subjectNumber as string
  if (!subjectNumber) {
    return res.status(400).json({ success: false, message: 'subjectNumber required' })
  }

  const author = await User.findOne({ email: user.email.toLowerCase() }).select('_id').lean()
  if (!author) {
    return res.status(200).json({ success: true, data: [] })
  }

  const classIds = await Class.find({ subjectNumber: subjectNumber.trim() }).distinct('_id')
  if (classIds.length === 0) {
    return res.status(200).json({ success: true, data: [] })
  }

  const reviews = await ClassReview.find({
    author: (author as any)._id,
    class: { $in: classIds },
  })
    .populate('class', 'term academicYear subjectNumber')
    .lean()

  const terms = (reviews as any[])
    .filter((r) => r.class?.term)
    .map((r) => ({
      term: r.class.term,
      academicYear: r.class.academicYear,
      label: formatTermDisplay(r.class.term),
    }))
  const seen = new Set<string>()
  const unique = terms.filter((t) => {
    const key = `${t.academicYear}-${t.term}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  // Sort by term descending (most recent first) for prefill
  unique.sort((a, b) => compareTermsLatest(a.term, b.term))

  return res.status(200).json({ success: true, data: unique })
}
