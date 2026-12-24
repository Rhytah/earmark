import { createContext } from 'react'

/**
 * Which space the app is showing: personal (activeSpaceId = null) or a shared profile.
 * The default (outside the provider) is personal, so data hooks work anywhere.
 */
export const SpaceContext = createContext({
  activeSpaceId: null,
  activeSpace: null,
  profiles: [],
  members: [],
  invites: [],
  loading: false,
  setActiveSpaceId: () => {},
  refresh: async () => {},
  memberName: () => '',
})
