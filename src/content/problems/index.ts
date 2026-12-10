import type { Problem } from '../types'
import { chatApp } from './chat-app'
import { newsFeed } from './news-feed'
import { rateLimiter } from './rate-limiter'
import { urlShortener } from './url-shortener'
import { webCrawler } from './web-crawler'

export const problems: Problem[] = [urlShortener, rateLimiter, chatApp, newsFeed, webCrawler]
