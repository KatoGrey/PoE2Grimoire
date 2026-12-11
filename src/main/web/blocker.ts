/**
 * Lighter Maxroll PoE 2 pages: cancels cross-site ad and tracker frames while keeping Maxroll's
 * own pages, game data JSONs, embedded videos, and captcha challenges intact.
 */
import type { Session } from 'electron'

const FRAME_ALLOW = [
  'maxroll.gg',
  'youtube.com',
  'youtube-nocookie.com',
  'twitch.tv',
  'recaptcha.net',
  'challenges.cloudflare.com'
]

const AD_HOSTS = [
  // Google ads & analytics
  'doubleclick.net',
  'googlesyndication.com',
  'googletagservices.com',
  'googleadservices.com',
  'adservice.google.com',
  'googletagmanager.com',
  'google-analytics.com',
  // Header bidding, SSPs & cookie syncs
  'amazon-adsystem.com',
  'pubmatic.com',
  'rubiconproject.com',
  'openx.net',
  'indexww.com',
  'casalemedia.com',
  '3lift.com',
  'the-ozone-project.com',
  'lijit.com',
  'sovrn.com',
  'a-mo.net',
  'adform.net',
  'fwmrm.net',
  'gumgum.com',
  'presage.io',
  'onetag-sys.com',
  'plusoneads.com',
  'seedtag.com',
  'smartadserver.com',
  'sharethrough.com',
  'krushmedia.com',
  'sonobi.com',
  'undertone.com',
  'streamrail.com',
  'yellowblue.io',
  'nexverse.ai',
  'temu.com',
  'cpmstar.com',
  'nexx360.io',
  // Exchanges, verification & identity trackers
  'criteo.com',
  'criteo.net',
  'adnxs.com',
  'taboola.com',
  'outbrain.com',
  'media.net',
  'teads.tv',
  'yieldmo.com',
  '33across.com',
  'contextweb.com',
  'emxdgt.com',
  'adsrvr.org',
  'bidswitch.net',
  'quantserve.com',
  'quantcount.com',
  'scorecardresearch.com',
  'moatads.com',
  'doubleverify.com',
  'adsafeprotected.com',
  'adlightning.com',
  'confiant-integrations.net',
  'rlcdn.com',
  'id5-sync.com',
  'liadm.com',
  'crwdcntrl.net',
  'tapad.com',
  'agkn.com',
  'bluekai.com',
  'demdex.net',
  'everesttech.net',
  'mathtag.com',
  'improvedigital.com',
  'richaudience.com',
  'smilewanted.com',
  'adkernel.com',
  'e-planning.net',
  'connatix.com',
  'primis.tech',
  'aniview.com',
  'districtm.io',
  'openwebmp.com',
  'kargo.com',
  'minutemedia-prebid.com',
  'adtelligent.com',
  'rtbhouse.com',
  'mgid.com',
  'zemanta.com',
  'adition.com',
  'yieldlab.net',
  'adhese.com',
  'smaato.net',
  'inmobi.com',
  'ads.yahoo.com',
  'analytics.yahoo.com',
  'bat.bing.com',
  'facebook.net',
  'hotjar.com',
  'clarity.ms'
]

function hostOf(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'ws:' || u.protocol === 'wss:'
      ? u.hostname.toLowerCase()
      : null
  } catch {
    return null
  }
}

export function hostMatches(host: string, list: readonly string[]): boolean {
  return list.some((d) => host === d || host.endsWith('.' + d))
}

/** Pure request classifier: returns true when a request from a Maxroll page should be cancelled. */
export function shouldBlock(url: string, resourceType: string): boolean {
  if (resourceType === 'mainFrame') return false
  const host = hostOf(url)
  if (!host) return false
  if (hostMatches(host, AD_HOSTS)) return true
  if (resourceType === 'subFrame') {
    if (hostMatches(host, FRAME_ALLOW)) return false
    if (host === 'www.google.com' && /^https:\/\/www\.google\.com\/recaptcha\//.test(url)) return false
    return true
  }
  return false
}

/** Install the ad/tracker request filter on the Maxroll session; reads `enabled()` live. */
export function installBlocker(ses: Session, enabled: () => boolean): void {
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, cb) => {
    cb({ cancel: enabled() && shouldBlock(details.url, details.resourceType) })
  })
}
