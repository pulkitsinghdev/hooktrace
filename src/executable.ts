import {accessSync,constants,realpathSync,statSync} from 'node:fs'
import {delimiter,isAbsolute,join} from 'node:path'

// Finds a program by its full path. Folders that are relative or that any user can write to are skipped,
// so another account cannot plant a program with the same name.
export function executable(name:string,path=process.env.PATH??'',platform=process.platform){
 if(!/^[a-z0-9-]+$/.test(name))throw Error('Unexpected program name')
 for(const dir of path.split(delimiter)){
  if(!isAbsolute(dir))continue
  for(const file of platform==='win32'?[name+'.exe']:[name])try{
   if(platform!=='win32'&&(statSync(dir).mode&0o002))continue
   const found=realpathSync(join(dir,file))
   accessSync(found,constants.X_OK)
   if(statSync(found).isFile())return found
  }catch{/* not in this folder */}
 }
 throw Error('Install '+name+' in a protected folder on PATH')
}
