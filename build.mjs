import {build} from 'esbuild'
import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {dirname} from 'node:path'
process.chdir(dirname(fileURLToPath(import.meta.url)))
const hash=s=>createHash('sha256').update(s).digest('hex')
const result=await build({
  entryPoints:['src/main.mjs'],bundle:true,minify:true,legalComments:'none',charset:'utf8',
  platform:'browser',target:['chrome93','safari15.4','firefox99'],format:'iife',write:false,metafile:true,
  loader:{'.css':'text'}
})
if(Object.keys(result.metafile.inputs).some(s=>!s.startsWith('src/')))throw Error('Unexpected dependency')
const buildLic=read('vendor/esbuild-MIT.txt','utf8').trim().replaceAll('\r','')
const js='/* 澄流本地助手 1.0.0 | esbuild 0.25.12\n'+buildLic+'\n*/\n'+result.outputFiles[0].text.trim()
if(/<\/?script\b|<!--|-->|KANO_PLUGIN_(?:START|END)|kano_disabled/i.test(js))throw Error('不安全的标记，请检查构建结果')
const name='Qingliu-Local-1.0.0.txt'
const script='<script>\n'+js+'\n</script>'
const payload='<!-- [KANO_PLUGIN_START] '+name+' -->\n'+script+'\n<!-- [KANO_PLUGIN_END] '+name+' -->\n'
mkdirSync('dist',{recursive:true})
write('dist/'+name,payload)
const examples=[['usage.csv','流量 · 旧报表练习']].map(([file,label])=>{
  const src=read('samples/'+file,'utf8').replaceAll('\r\n','\n').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  return '<div class="sim-item"><label>'+label+'<textarea readonly spellcheck="false">'+src+'</textarea></label><button type="button" data-sample="'+file+'">保存 '+file+'</button></div>'
}).join('\n')
const demo=read('src/preview.html','utf8').replace('<!-- LOCAL_EXAMPLES -->',()=>examples).replace('<!-- LOCAL_PAYLOAD -->',()=>script)
if(!demo.includes(script))throw Error('预览载荷不匹配')
write('dist/Preview.html',demo)
console.log('Plugin',name,Buffer.byteLength(payload),'bytes','SHA256',hash(payload))
console.log('Identical script in simulation',hash(script))
