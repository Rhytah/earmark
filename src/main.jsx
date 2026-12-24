import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { captureWebShare } from './lib/smsShare'
import { captureInviteFromUrl } from './lib/sharedProfiles'

captureWebShare()
// Before auth handles the URL: keep a shared-profile invite token until the person signs in.
captureInviteFromUrl()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
