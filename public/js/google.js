import {api} from './common.js'

export function googleSignInButton(role,enabled) {
  return '<button type="button" data-google="'+(role==='staff'?'staff':'customer')+'"'+
    (enabled?'':' disabled title="Sign-in is being set up"')+'>Continue with Google</button>'
}
export function setupGoogleSignIn() {
  document.addEventListener('click',async e=>{
    const button=e.target.closest('button[data-google]')
    if(!button||button.disabled)return
    button.disabled=true
    try {
      const {url}=await api('/auth/google/start?role='+button.dataset.google,'POST',{})
      const target=new URL(url)
      if(target.protocol!=='https:'||!/^[a-z0-9]+\.supabase\.co$/.test(target.host)||
        target.pathname!=='/auth/v1/authorize')throw Error('Invalid sign-in address')
      location.assign(target.href)
    } catch {
      button.disabled=false
      alert('Google sign-in could not start. Please retry.')
    }
  })
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
  if(location.search==='?signin=failed'){
    history.replaceState(null,'',location.pathname)
    alert('Sign-in was not completed. Check your Google account and try again.')
  }
}
