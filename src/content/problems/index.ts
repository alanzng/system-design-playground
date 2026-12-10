import type { Problem } from '../types'
import { chatApp } from './chat-app'
import { newsFeed } from './news-feed'
import { urlShortener } from './url-shortener'

export const problems: Problem[] = [urlShortener, chatApp, newsFeed]
