import {expect,it} from 'vitest'
import {renderToStaticMarkup} from 'react-dom/server'
import {LoginField} from '../web/workspaces.tsx'
import {loginName} from '../src/platform/server.ts'

const pattern=/pattern="([^"]+)"/.exec(renderToStaticMarkup(<LoginField/>))?.[1]??''
// Browsers compile the pattern attribute with the v flag and ignore it when invalid.
const browser=new RegExp('^(?:'+pattern+')$','v')
it.each(['own-er','own_er','own.er','Owner1','abc','-ab','a'.repeat(48)])('accepts %s in the form and on the server',name=>{
 expect(browser.test(name)).toBe(true)
 expect(loginName.safeParse(name).success).toBe(true)
})
it.each(['ab','a'.repeat(49),'own er','own@er','öwner','own/er'])('rejects %s in the form and on the server',name=>{
 expect(browser.test(name)).toBe(false)
 expect(loginName.safeParse(name).success).toBe(false)
})
