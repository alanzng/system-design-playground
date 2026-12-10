import type { Problem } from '../types'
import { chatApp } from './chat-app'
import { keyValueStore } from './key-value-store'
import { newsFeed } from './news-feed'
import { notificationSystem } from './notification-system'
import { rateLimiter } from './rate-limiter'
import { urlShortener } from './url-shortener'
import { webCrawler } from './web-crawler'

export const problems: Problem[] = [urlShortener, rateLimiter, notificationSystem, chatApp, newsFeed, webCrawler, keyValueStore]
