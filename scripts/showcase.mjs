// Writes the public counts of the archived run: node --import tsx scripts/showcase.mjs <archive-name>
// Only archives in runs/local-evidence can be read.
import {existsSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {archive} from '../src/report/archive.ts'
import {build,publish} from '../src/report/engine.ts'

const root='runs/local-evidence',name=existsSync(root)?readdirSync(root).find(n=>n===process.argv[2]):undefined
if(!name)throw Error('Pass the name of an archive in '+root)
writeFileSync('web/showcase.json',JSON.stringify(publish(build(archive(join(root,name)))),null,1)+'\n')
