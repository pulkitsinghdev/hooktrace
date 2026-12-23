// @vitest-environment jsdom
import {act} from 'react'
import {afterEach,expect,it,vi} from 'vitest'
import type {Config} from '../web/api.ts'
import {Entry} from '../web/entry.tsx'
import {button,click,fill,has,leave,network,Refusal,settle,show,text} from './support/page.tsx'

const config:Config={accounts:'email',signup:'open',accessCode:false,captcha:null,contact:null},login='me@example.com',password='a long passphrase'
afterEach(async()=>{await leave();delete (window as {turnstile?:unknown}).turnstile;document.head.innerHTML='';vi.unstubAllGlobals()})
it('signs in, and shows the reason when the service refuses',async()=>{
 const n=network({'POST /account/login':new Refusal(401,{error:'Email or password is wrong',code:'login'})}),entered=vi.fn()
 await show(<Entry config={config} invited={false} entered={entered}/>);await fill(document,{login});await click('Sign in');expect(n.calls).toEqual([]);expect(document.querySelector<HTMLInputElement>('[name=password]')!.minLength).toBeGreaterThanOrEqual(12)
 await fill(document,{password});await click('Sign in');expect(text()).toContain('Email or password is wrong');expect(entered).not.toHaveBeenCalled()
 n.routes['POST /account/login']={ok:true};await click('Sign in');expect(entered).toHaveBeenCalledTimes(1);expect(n.sent('/account/login')[1]).toEqual({login,password})
})
it('registers only with the access code and accepted terms, then asks for the email',async()=>{
 const n=network({'POST /account/register':{ok:true,next:'email'}})
 await show(<Entry config={{...config,accessCode:true}} invited entered={vi.fn()}/>);expect(text()).toContain('accept your invitation');await click('Create an account')
 await fill(document,{login,password});await click('Register');expect(n.calls).toEqual([])
 await fill(document,{code:'invited',terms:true});await click('Register');expect(n.sent('/account/register')).toEqual([{login,password,code:'invited',terms:true}])
 expect(text()).toContain('a message is on its way');await click('Sign in instead');expect(has('Sign in')).toBe(true)
})
it('uses local user names without email features in the local edition',async()=>{
 const n=network({'POST /account/register':{ok:true}}),entered=vi.fn()
 await show(<Entry config={{...config,accounts:'local'}} invited={false} entered={entered}/>);expect(text()).toContain('LOCAL EDITION');expect(has('Forgot password or lost link')).toBe(false)
 await click('Create an account');expect(document.querySelector('[name=terms]')).toBeNull();await fill(document,{login:'night-owner',password});await click('Register')
 expect(n.sent('/account/register')).toEqual([{login:'night-owner',password}]);expect(entered).toHaveBeenCalled()
})
it('does not offer registration while it is closed',async()=>{
 network({});await show(<Entry config={{...config,signup:'closed'}} invited={false} entered={vi.fn()}/>);expect(has('Create an account')).toBe(false)
 await click('Forgot password or lost link');expect(document.querySelector('[name=password]')).toBeNull()
})
it('sends a reset link without revealing whether the address exists',async()=>{
 const n=network({'POST /account/forgot':{ok:true,next:'email'}});await show(<Entry config={config} invited={false} entered={vi.fn()}/>);await click('Forgot password or lost link')
 await fill(document,{login});await click('Send link');expect(n.sent('/account/forgot')).toEqual([{login}]);expect(text()).toContain('If the address can be used')
})
it.each([['verify','Verify and sign in'],['reset','Save password']] as const)('completes a %s link with its token',async(kind,name)=>{
 const n=network({['POST /account/'+kind]:{ok:true}}),entered=vi.fn();await show(<Entry config={config} link={{kind,token:'one-time'}} invited={false} entered={entered}/>)
 expect(document.querySelector('[name=login]')).toBeNull();await fill(document,{password});await click(name);expect(n.sent('/account/'+kind)).toEqual([{password,token:'one-time'}]);expect(entered).toHaveBeenCalled()
})
it('waits for the bot check and asks for a new one after a failure',async()=>{
 let answer:(t:string)=>void=()=>{},expired=()=>{}
 const render=vi.fn((_e:HTMLElement,o:{callback:(t:string)=>void,'expired-callback':()=>void})=>{answer=o.callback;expired=o['expired-callback'];return 'widget'}),remove=vi.fn()
 Object.assign(window,{turnstile:{render,remove}})
 const n=network({'POST /account/register':new Refusal(403,{error:'The check failed',code:'captcha'})})
 await show(<Entry config={{...config,captcha:'site-key'}} invited={false} entered={vi.fn()}/>);await click('Create an account');await fill(document,{login,password,terms:true});expect(button('Register').disabled).toBe(true)
 await act(async()=>answer('proof'));expect(button('Register').disabled).toBe(false);await act(async()=>expired());expect(button('Register').disabled).toBe(true)
 await act(async()=>answer('proof'));await click('Register');expect(n.sent('/account/register')[0]).toMatchObject({captcha:'proof'});expect(text()).toContain('The check failed')
 expect(button('Register').disabled).toBe(true);expect(render).toHaveBeenCalledTimes(2);expect(remove).toHaveBeenCalledWith('widget')
})
it('loads the bot check script when needed and says so if it is blocked',async()=>{
 network({});await show(<Entry config={{...config,captcha:'site-key'}} invited={false} entered={vi.fn()}/>);await click('Create an account')
 const script=document.querySelector('script')!;expect(script.src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
 const before=text();await act(async()=>{script.dispatchEvent(new Event('error'))});await settle();expect(text()).not.toBe(before);expect(button('Register').disabled).toBe(true)
})
