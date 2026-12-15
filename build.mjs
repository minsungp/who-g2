import { cp, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = dirname(fileURLToPath(import.meta.url))
const sdk = resolve(root, 'node_modules/@evenrealities/even_hub_sdk')
const manifest = JSON.parse(await readFile(resolve(root,'app.json')))
const dependency = JSON.parse(await readFile(resolve(sdk,'package.json')))
if (dependency.version !== manifest.min_sdk_version || dependency.minAppVersion !== manifest.min_app_version)
  throw Error('Check the Even Hub app and SDK version requirements')
const out = resolve(root, 'dist')
await rm(out, { recursive:true, force:true })
await mkdir(out)
for (const path of ['index.html','memory.js','who.js','who.css']) await cp(resolve(root,'src',path),resolve(out,path))
await cp(resolve(sdk,'dist/index.js'),resolve(out,'sdk.js'))
await cp(resolve(sdk,'LICENSE'),resolve(out,'even-sdk-license.txt'))
console.log('Packaged files',await readdir(out))
