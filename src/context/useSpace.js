import { useContext } from 'react'
import { SpaceContext } from './spaceContext'

export function useSpace() {
  return useContext(SpaceContext)
}
