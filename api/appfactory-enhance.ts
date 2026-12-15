import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireAppFactoryToken } from './lib/appfactory-auth.js'
import { proposeAppFactoryLandingEdits } from './lib/appfactory-gemini.js'

export const config = { maxDuration: 60 }

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  if (!requireAppFactoryToken(req, res)) return
  res.setHeader('Cache-Control', 'no-store')
  const body: unknown = req.body
  if (!record(body) || Object.keys(body).some(k => !['version','mode','brief','targets','findings'].includes(k)) ||
      body.version !== 1 || typeof body.mode !== 'string' || !['enhance','redesign','convert'].includes(body.mode) ||
      typeof body.brief !== 'string' || !body.brief.trim() || body.brief.length > 8000 ||
      !Array.isArray(body.targets) || body.targets.length > 100 || !Array.isArray(body.findings) ||
      JSON.stringify(body).length > 100000) {
    return res.status(400).json({ error: 'Invalid bounded proposal request' })
  }
  try {
    const result = await proposeAppFactoryLandingEdits(body)
    if (!record(result) || Object.keys(result).length !== 1 || !Array.isArray(result.edits) || result.edits.length > 100) {
      return res.status(502).json({ error: 'Invalid model proposal' })
    }
    // This service proposes only. AppFactory validates every edit against the original config before review.
    return res.status(200).json({ edits: result.edits })
  } catch {
    return res.status(502).json({ error: 'Landing proposal unavailable' })
  }
}
