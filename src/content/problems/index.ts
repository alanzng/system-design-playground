import type { Problem } from '../types'
import { chatApp } from './chat-app'
import { urlShortener } from './url-shortener'

export const problems: Problem[] = [urlShortener, chatApp]
