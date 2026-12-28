import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { captureWebShare } from './lib/smsShare'
import { captureInviteFromUrl, inviteTokenFromUrl, storePendingInvite } from './lib/sharedProfiles'
import { listenForAppUrls } from './lib/native'
import { reloadWhenOutdated } from './lib/freshVersion'

reloadWhenOutdated()
captureWebShare()
// Before auth handles the URL: keep a shared-profile invite token until the person signs in.
captureInviteFromUrl()
// In the iOS/Android app, invite links arrive as app-link / earmark:// URLs.
listenForAppUrls((url) => {
  const token = inviteTokenFromUrl(url)
  if (token) storePendingInvite(token)
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
