import { createContext, useContext } from 'react'

export const ToastContext = createContext({ toast: () => {} })

/**
 * toast('Saved')  or  toast({ message, tone: 'success' | 'error' | 'info', action: { label, onClick }, duration })
 */
export function useToast() {
  return useContext(ToastContext).toast
}
