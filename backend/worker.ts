import type { SiteConfig } from '../src/blocks/types.js'
import { exportSiteToHTML } from '../src/lib/export-html.js'
import { normalizeGeneratedSiteConfig } from '../api/lib/appfactory-export-normalize.js'
import { generateAppFactorySiteConfig, proposeAppFactoryLandingEdits, type GeminiSettings } from '../api/lib/appfactory-gemini.js'
import { enrichSiteConfigWithPexels } from '../api/lib/appfactory-pexels.js'

export interface Env extends GeminiSettings {
  APPFACTORY_ENGINE_TOKEN?: string
  PEXELS_API_KEY?: string
  ASSETS: { fetch(request: Request): Promise<Response> }
}
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const json = (body: unknown, status=200) => Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
const encoder = new TextEncoder()
async function equalSecret(a: string, b: string): Promise<boolean> {
  const [x,y] = await Promise.all([a,b].map(async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))))
  let diff=0
  for(let i=0;i<x.length;i++) diff |= x[i]^y[i]
  return diff===0
}
async function readBounded(req: Request, limit: number): Promise<unknown> {
  const reader=req.body?.getReader()
  if(!reader) throw new Error('invalid')
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let bytes=0,raw=''
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      bytes+=value.byteLength
      if(bytes>limit){await reader.cancel();throw new RangeError('oversized')}
      raw+=decoder.decode(value,{stream:true})
    }
    return JSON.parse(raw+decoder.decode())
  }finally{reader.releaseLock()}
}
function validProposal(b: Record<string,unknown>): boolean {
  return Object.keys(b).every(k=>['version','mode','brief','targets','findings'].includes(k)) &&
    b.version===1 && typeof b.mode==='string' && ['enhance','redesign','convert'].includes(b.mode) &&
    typeof b.brief==='string' && !!b.brief.trim() && b.brief.length<=8000 &&
    Array.isArray(b.targets) && b.targets.length<=100 && Array.isArray(b.findings) && b.findings.length<=300
}
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path=new URL(req.url).pathname
    if(path==='/health' && req.method==='GET'){
      const ready=!!env.APPFACTORY_ENGINE_TOKEN?.trim() && !!env.GEMINI_API_KEY?.trim()
      return json({status:ready?'ok':'degraded',service:'appfactory-openpage-engine',runtime:'cloudflare',generationConfigured:!!env.GEMINI_API_KEY?.trim(),authenticationConfigured:!!env.APPFACTORY_ENGINE_TOKEN?.trim()},ready?200:503)
    }
    if(!path.startsWith('/api/') && path!=='/api') return env.ASSETS.fetch(req)
    if(path==='/api/deploy') return json({error:'Use AppFactory GitHub and Cloudflare publishing pipeline'},410)
    if(!['/api/appfactory-generate','/api/appfactory-enhance','/api/appfactory-export','/api/generate'].includes(path))return json({error:'Not found'},404)
    if(req.method!=='POST')return json({error:'Method not allowed'},405)
    const secret=env.APPFACTORY_ENGINE_TOKEN?.trim()
    if(!secret)return json({error:'Engine authentication not configured'},503)
    const provided=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]?.trim()
    if(!provided || provided.length>4096 || !(await equalSecret(provided,secret)))return json({error:'Unauthorized'},401)
    if(!req.headers.get('content-type')?.toLowerCase().includes('application/json'))return json({error:'Content-Type must be application/json'},415)
    let body:unknown
    try{body=await readBounded(req,path==='/api/appfactory-export'?1_000_000:100_000)}
    catch(e){return json({error:e instanceof RangeError?'Request too large':'Invalid JSON'},e instanceof RangeError?413:400)}
    if(!record(body))return json({error:'Invalid body'},400)
    try{
      if(path==='/api/appfactory-generate'||path==='/api/generate'){
        if(typeof body.prompt!=='string'||!body.prompt.trim()||body.prompt.length>16000)return json({error:'prompt is required'},400)
        const generated=await generateAppFactorySiteConfig(body.prompt,env)
        return json(await enrichSiteConfigWithPexels(generated,body.prompt,env))
      }
      if(path==='/api/appfactory-enhance'){
        if(!validProposal(body))return json({error:'Invalid bounded proposal request'},400)
        const proposal=await proposeAppFactoryLandingEdits(body,env)
        if(!record(proposal)||Object.keys(proposal).length!==1||!Array.isArray(proposal.edits)||proposal.edits.length>100)return json({error:'Invalid model proposal'},502)
        return json({edits:proposal.edits})
      }
      const site=normalizeGeneratedSiteConfig(body.config)
      if(!record(site)||typeof site.name!=='string'||!site.name.trim()||!((Array.isArray(site.blocks)&&site.blocks.length)||(Array.isArray(site.pages)&&site.pages.length)))return json({error:'config must be a valid OpenPage SiteConfig'},400)
      const raw=record(body.settings)?body.settings:{}
      const get=(key:string)=>typeof raw[key]==='string'?raw[key] as string:undefined
      const html=exportSiteToHTML(site as unknown as SiteConfig,{settings:{siteName:get('siteName')??site.name,siteDescription:get('siteDescription'),language:get('language'),seoTitle:get('seoTitle'),seoDescription:get('seoDescription'),faviconUrl:get('faviconUrl'),ogImageUrl:get('ogImageUrl')}})
      return new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"sandbox; default-src 'none'"}})
    }catch{return json({error:path==='/api/appfactory-enhance'?'Landing proposal unavailable':'Engine operation failed'},502)}
  }
}
