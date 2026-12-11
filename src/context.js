import { createContext, useContext } from 'react'

/** Shared app state: data, favorites, the API key and the announcer for screen readers. */
export const AppContext = createContext(null)

export function useApp() {
  return useContext(AppContext)
}
