import type { Problem } from '../types'
import { chatApp } from './chat-app'
import { distributedCache } from './distributed-cache'
import { googleDrive } from './google-drive'
import { keyValueStore } from './key-value-store'
import { newsFeed } from './news-feed'
import { notificationSystem } from './notification-system'
import { rateLimiter } from './rate-limiter'
import { searchAutocomplete } from './search-autocomplete'
import { urlShortener } from './url-shortener'
import { webCrawler } from './web-crawler'
import { youtube } from './youtube'

export const problems: Problem[] = [
  urlShortener,
  rateLimiter,
  notificationSystem,
  searchAutocomplete,
  chatApp,
  newsFeed,
  youtube,
  webCrawler,
  googleDrive,
  distributedCache,
  keyValueStore,
]
