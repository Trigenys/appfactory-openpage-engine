import { describe, it, expect, vi, afterEach } from 'vitest'
import worker, { type Env } from '../backend/worker'
const base='https://engine.example'
const env:Env={APPFACTORY_ENGINE_TOKEN:'fixture-token',ASSETS:{fetch:async()=>new Response('editor')}}
const request=(path:string,body:unknown,token='fixture-token')=>new Request(base+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)})
afterEach(()=>vi.restoreAllMocks())
describe('Cloudflare engine transport',()=>{
  it('serves editor assets and isolates unknown API routes',async()=>{
    expect(await (await worker.fetch(new Request(base+'/editor'),env)).text()).toBe('editor')
    expect((await worker.fetch(new Request(base+'/api/unknown'),env)).status).toBe(404)
    expect((await worker.fetch(new Request(base+'/health'),env)).status).toBe(503)
  })
  it('protects AI and export endpoints before parsing',async()=>{
    for(const path of ['/api/appfactory-generate','/api/appfactory-enhance','/api/appfactory-export','/api/generate']){
      expect((await worker.fetch(request(path,{},'incorrect'),env)).status).toBe(401)
      expect((await worker.fetch(request(path,{}),{...env,APPFACTORY_ENGINE_TOKEN:undefined})).status).toBe(503)
    }
  })
  it('exports existing site config through the same renderer',async()=>{
    const r=await worker.fetch(request('/api/appfactory-export',{config:{name:'Demo',blocks:[{id:'hero',type:'hero',variant:'centered',props:{headline:'Real product',subheadline:'Useful product',primaryCta:'Contact'}}]}}),env)
    expect(r.status).toBe(200)
    expect(await r.text()).toContain('Real product')
    expect(r.headers.get('cache-control')).toBe('no-store')
  })
  it('keeps bounded enhancement fail-closed without model credentials',async()=>{
    expect((await worker.fetch(request('/api/appfactory-enhance',{version:1,mode:'enhance',brief:'Product',targets:[],findings:[]}),env)).status).toBe(502)
    expect((await worker.fetch(request('/api/appfactory-enhance',{version:1,mode:'unknown'}),env)).status).toBe(400)
    expect((await worker.fetch(request('/api/deploy',{}),env)).status).toBe(410)
  })
  it('rejects oversized payloads',async()=>{
    expect((await worker.fetch(request('/api/appfactory-generate',{prompt:'a'.repeat(100001)}),env)).status).toBe(413)
  })
  it('reuses the existing Gemini transport with request-scoped bindings',async()=>{
    const provider=vi.spyOn(globalThis,'fetch').mockResolvedValue(Response.json({candidates:[{content:{parts:[{text:JSON.stringify({name:'Demo',blocks:[]})}]}}]}))
    const r=await worker.fetch(request('/api/appfactory-generate',{prompt:'Create a landing page for Demo.'}),{...env,GEMINI_API_KEY:'fake-gemini',GEMINI_MODEL:'fixture-model'})
    expect(r.status).toBe(200)
    expect(provider.mock.calls[0][0]).toContain('/fixture-model:generateContent')
    expect(new Headers(provider.mock.calls[0][1]?.headers).get('x-goog-api-key')).toBe('fake-gemini')
    expect(await r.json()).toMatchObject({name:'Demo'})
  })
})
