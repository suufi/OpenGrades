import { createHash, timingSafeEqual } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

import type { NextApiRequest, NextApiResponse } from 'next'
import { withApiLogger } from '@/utils/apiLogger'
import mongoConnection from '@/utils/mongoConnection'
import { describeWarehouseSync } from '@/utils/warehouseReport'
import {
  findPayloadProblem,
  getWarehouseMode,
  previewWarehouseSync,
  runWarehouseSync,
  type WarehousePayload,
} from '@/utils/warehouseRun'

const MAX_COMPRESSED_BYTES = 10 * 1024 * 1024
const MAX_BYTES = 100 * 1024 * 1024

export const config = { api: { bodyParser: false } }

const digest = (value: string) => new Uint8Array(createHash('sha256').update(value).digest())

function hasSecret(req: NextApiRequest): boolean {
  const secret = process.env.WAREHOUSE_SYNC_SECRET
  if (!secret) return false
  return timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${secret}`))
}

async function readPayload(req: NextApiRequest): Promise<WarehousePayload> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_COMPRESSED_BYTES) throw new Error('Too large')
    chunks.push(chunk)
  }
  const body = new Uint8Array(Buffer.concat(chunks))
  const json = req.headers['content-encoding'] === 'gzip' ? gunzipSync(body, { maxOutputLength: MAX_BYTES }) : body
  return JSON.parse(new TextDecoder().decode(json))
}

// Called every night by scripts/warehouse-nightly.py, which can reach the warehouse
async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ success: false, message: 'Method not allowed.' })
  }
  if (!hasSecret(req)) return res.status(401).json({ success: false, message: 'Not allowed.' })

  let payload: WarehousePayload
  try {
    payload = await readPayload(req)
  } catch {
    return res.status(400).json({ success: false, message: 'The body could not be read.' })
  }
  const problem = findPayloadProblem(payload)
  if (problem) return res.status(422).json({ success: false, message: problem })

  const mode = getWarehouseMode(process.env.WAREHOUSE_SYNC)
  const dryRun = payload.dryRun === true
  if (mode === 'off' && !dryRun) {
    return res.status(200).json({ success: true, data: { mode, reports: [], summary: null } })
  }

  try {
    await mongoConnection()
    const reports = dryRun ? await previewWarehouseSync(payload) : await runWarehouseSync(payload, mode === 'on' ? 'on' : 'report')
    if (!reports) return res.status(409).json({ success: false, message: 'Another sync is running.' })

    const summary = reports
      .flatMap((report) => describeWarehouseSync(report, mode === 'on' || dryRun)?.text ?? [])
      .join('\n\n') || null
    return res.status(200).json({ success: true, data: { mode, dryRun, reports, summary } })
  } catch (error) {
    console.error('Warehouse sync failed:', error)
    return res.status(500).json({ success: false, message: error instanceof Error ? error.message : 'The sync failed.' })
  }
}

export default withApiLogger(handler)
