'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'

const LoginDraft = createContext<{ text: string; write: (text: string) => void } | null>(null)

// This draft survives replacing the NextAuth provider during native handoff.
// It stays in this renderer and is cleared on failure, cancellation or adoption.
export function BotLoginDraftProvider({ children }: { children: ReactNode }) {
  const [text, write] = useState('')
  return <LoginDraft.Provider value={{ text, write }}>{children}</LoginDraft.Provider>
}

export function useBotLoginDraft() {
  return useContext(LoginDraft)
}
