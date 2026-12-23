// A native modal dialog: the browser keeps focus inside, closes it on Escape and returns focus afterwards.
export function ask(question:string,action='Continue'):Promise<boolean>{
 if(typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal)return Promise.resolve(confirm(question))
 return new Promise(done=>{
  const dialog=document.createElement('dialog'),form=document.createElement('form'),text=document.createElement('p'),row=document.createElement('div'),no=document.createElement('button'),yes=document.createElement('button')
  form.method='dialog';text.id='question';text.textContent=question;dialog.setAttribute('aria-labelledby','question');row.className='actions'
  no.type=yes.type='submit';no.value='no';yes.value='yes';no.textContent='Cancel';yes.textContent=action;no.className='quiet';no.autofocus=true
  row.append(yes,no);form.append(text,row);dialog.append(form);document.body.append(dialog)
  dialog.addEventListener('close',()=>{dialog.remove();done(dialog.returnValue==='yes')},{once:true})
  dialog.showModal()
 })
}
