// Writes the public counts of the archived run: node --import tsx scripts/showcase.mjs <archive-directory>
import {writeFileSync} from 'node:fs'
import {archive} from '../src/report/archive.ts'
import {build,publish} from '../src/report/engine.ts'

if(!process.argv[2])throw Error('Pass the archive directory')
writeFileSync('web/showcase.json',JSON.stringify(publish(build(archive(process.argv[2]))),null,1)+'\n')
