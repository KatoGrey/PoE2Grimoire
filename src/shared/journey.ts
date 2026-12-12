export interface JourneyVisit {
  zone: string
  areaLevel?: number
  durationMs: number
  deaths: number
}

export interface JourneySnapshot {
  status: 'off' | 'loading' | 'missing' | 'watching' | 'error'
  zone?: string
  areaLevel?: number
  /** Last level announcement, which can belong to a party member. */
  level?: number
  startedAt?: number
  enteredAt?: number
  deaths: number
  zoneDeaths: number
  visits: number
  recent: JourneyVisit[]
}

export function formatElapsed(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  const hours = Math.floor(seconds / 3600)
  const mins = String(Math.floor(seconds / 60) % 60)
  return (hours ? hours + ':' + mins.padStart(2, '0') : mins) + ':' + String(seconds % 60).padStart(2, '0')
}

export interface CampaignReward {
  id: string
  act: number
  zone: string
  tip: string
  reward: string
  also?: string[]
}

// Selected 1.0 objectives, verified against PoE2DB quest and area data.
// See docs/review-journey.md for the sources and omissions.
const points = '+2 Weapon Set points'
export const campaignRewards: CampaignReward[] = [
  {
    id: 'beira',
    act: 1,
    zone: 'Clearfell',
    tip: 'Defeat Beira and use the Head of the Winter Wolf.',
    reward: '+10% Cold resistance'
  },
  { id: 'crowbell', act: 1, zone: 'Hunting Grounds', tip: 'Hunt down the Crowbell.', reward: points },
  {
    id: 'king',
    act: 1,
    zone: 'Freythorn',
    tip: 'Clear the rituals, defeat the King in the Mists and use the Gembloom Skull.',
    reward: '+30 Spirit'
  },
  {
    id: 'lute',
    act: 1,
    zone: 'Ogham Farmlands',
    tip: 'Find the lute in Una’s hut. Bring it back to her.',
    reward: points
  },
  {
    id: 'candlemass',
    act: 1,
    zone: 'Ogham Manor',
    tip: 'Defeat Candlemass and use the essence.',
    reward: '+20 maximum Life'
  },
  { id: 'kabala', act: 2, zone: 'Keth', tip: 'Defeat Kabala, Constrictor Queen.', reward: points },
  {
    id: 'vows',
    act: 2,
    zone: 'Valley of the Titans',
    also: ['Keth', 'The Bone Pits'],
    tip: 'Collect relics in Keth and the Bone Pits. Fit both into the medallion in the Valley.',
    reward: 'Charm or mana flask bonus'
  },
  { id: 'letter', act: 2, zone: 'Deshar', tip: 'Recover the Final Letter for Tradition’s Toll.', reward: points },
  { id: 'silverfist', act: 3, zone: 'Jungle Ruins', tip: 'Defeat Mighty Silverfist.', reward: points },
  {
    id: 'venom',
    act: 3,
    zone: 'Venom Crypts',
    tip: 'Take the poison to Servi and choose a draught.',
    reward: 'Stun, ailment or mana bonus'
  },
  {
    id: 'bog',
    act: 3,
    zone: 'The Azak Bog',
    tip: 'Defeat Ignagduk, the Bog Witch and use the skull.',
    reward: '+30 Spirit'
  },
  {
    id: 'blackjaw',
    act: 3,
    zone: "Jiquani's Machinarium",
    tip: 'Defeat Blackjaw and use the Flame Core.',
    reward: '+10% Fire resistance'
  },
  {
    id: 'heart',
    act: 3,
    zone: 'Aggorat',
    also: ['Utzaal'],
    tip: 'Bring a Sacrificial Heart from Utzaal to the altar in Aggorat.',
    reward: points
  },
  {
    id: 'beast',
    act: 4,
    zone: 'Isle of Kin',
    tip: 'Defeat the Blind Beast and drink the Sulphite Potion.',
    reward: '+10% Lightning resistance'
  },
  {
    id: 'mists',
    act: 4,
    zone: "Journey's End",
    tip: 'Finish Dark Mists and read the Mist-shrouded Tome.',
    reward: points
  },
  { id: 'yama', act: 4, zone: 'Halls of the Dead', tip: 'Defeat Yama the White.', reward: points },
  {
    id: 'tattoos',
    act: 4,
    zone: 'Halls of the Dead',
    tip: 'Finish all three tests. Choose an attribute or resistance for each tattoo.',
    reward: '3 ancestral tattoos'
  },
  {
    id: 'hinekora',
    act: 4,
    zone: 'Trial of the Ancestors',
    tip: 'Complete the trial and use the Tattoo of Hinekora.',
    reward: points
  },
  {
    id: 'lesson',
    act: 4,
    zone: 'Whakapanu Island',
    also: ['Ngakanu'],
    tip: 'Take the Great White One’s fin to Kaimana in Ngakanu or Kingsmarch.',
    reward: 'Kaom’s or Rakiata’s Lesson'
  },
  {
    id: 'well',
    act: 5,
    zone: 'The Cisterns',
    tip: 'Restart the waterwheel for Elwynian. Drink the Mysterious Vial.',
    reward: '5% increased maximum Life'
  },
  {
    id: 'veronica',
    act: 5,
    zone: 'The Grand Arena',
    tip: 'Defeat Thrax, return Veronica and read the Book of Specialisation.',
    reward: points
  }
]

function zoneKey(zone: string): string {
  return zone.trim().toLowerCase().replace(/^the /, '').replace(/’/g, "'")
}

export function rewardsForZone(zone?: string): CampaignReward[] {
  if (!zone) return []
  const key = zoneKey(zone)
  return campaignRewards.filter((r) => zoneKey(r.zone) === key || r.also?.some((z) => zoneKey(z) === key))
}

export function remainingRewards(zone: string, checked: string[]) {
  return rewardsForZone(zone).filter((r) => !checked.includes(r.id))
}
