import type { NextApiRequest, NextApiResponse } from 'next'
import AutomationRun from '@/models/AutomationRun'
import { withApiLogger } from '@/utils/apiLogger'
import mongoConnection from '@/utils/mongoConnection'
import { getWarehouseMode, WAREHOUSE_RUN } from '@/utils/warehouseRun'

async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ success: false, message: 'Method not allowed.' })
  }

  await mongoConnection()
  const run = await AutomationRun.findById(WAREHOUSE_RUN).select('lastSuccessAt').lean()

  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).json({
    mode: getWarehouseMode(process.env.WAREHOUSE_SYNC),
    lastSuccessAt: run?.lastSuccessAt ?? null,
  })
}

export default withApiLogger(handler)
