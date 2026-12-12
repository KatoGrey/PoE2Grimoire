// Pure Path of Exile 2 Trial of the Sekhemas & Trial of Chaos (Ultimatum) Build-Aware Survival Guide.
// Zero Node or Electron runtime imports so it runs cleanly in both tests and renderer.

import type { Poe2BuildSheet } from './poe2-types'
import { deriveBuildTraits, type BuildTraits } from '../main/poe2/waystone-check'

export type TrialKind = 'sekhemas' | 'chaos'
export type TrialGrade = 'killer' | 'caution' | 'safe' | 'boon'
export type TrialCategory =
  | 'Major Affliction'
  | 'Minor Affliction'
  | 'Boon'
  | 'Room Priority'
  | 'Relic Priority'
  | 'Ultimatum Mod'

export interface TrialEntry {
  id: string
  trial: TrialKind
  name: string
  category: TrialCategory
  effect: string
  grade: TrialGrade
  buildNote: string
}

interface BuildContext {
  traits: BuildTraits | null
  isMelee: boolean
  buildName?: string
}

interface TrialRule {
  id: string
  trial: TrialKind
  name: string
  category: TrialCategory
  effect: string
  evaluate: (ctx: BuildContext) => { grade: TrialGrade; buildNote: string }
}

function detectMelee(sheet: Poe2BuildSheet): boolean {
  const step = sheet.skillSteps[sheet.skillSteps.length - 1]
  const tags = new Set<string>()
  const names: string[] = [sheet.title, sheet.className, sheet.ascendancy ?? '']
  if (step) {
    for (const g of step.groups) {
      if (g.enabled === false) continue
      names.push(g.active.name)
      for (const t of g.active.tags ?? []) tags.add(t.toLowerCase())
    }
  }
  if (tags.has('melee') || tags.has('slam') || tags.has('strike')) return true
  if (tags.has('spell') || tags.has('bow') || tags.has('crossbow') || tags.has('projectile')) return false
  const text = names.join(' ').toLowerCase()
  return /\b(warrior|titan|warbringer|smith|monk|invoker|sunder|slam|boneshatter|stampede|mace|quarterstaff|melee)\b/.test(
    text
  )
}

/* ------------------------------------------------------------------ */
/* Curated PoE 2 Trial of the Sekhemas & Trial of Chaos Rules          */
/* ------------------------------------------------------------------ */

const TRIAL_RULES: readonly TrialRule[] = [
  /* ---------- TRIAL OF THE SEKHEMAS: AFFLICTIONS ---------- */
  {
    id: 'sek-hollow-effigy',
    trial: 'sekhemas',
    name: 'Hollow Effigy (Remove All Energy Shield)',
    category: 'Major Affliction',
    effect: 'You have no Energy Shield for the remainder of the Trial.',
    evaluate: ({ traits }) => {
      if (!traits) {
        return {
          grade: 'killer',
          buildNote: 'Instant run-ender for Energy Shield & Chaos Inoculation builds; free for pure Life builds.'
        }
      }
      if (traits.hasChaosInoculation) {
        return {
          grade: 'killer',
          buildNote: 'FATAL with Chaos Inoculation — drops your effective pool to 1 Life and 1 Honour!'
        }
      }
      if (traits.usesEnergyShield) {
        return {
          grade: 'killer',
          buildNote: 'Strips your core Energy Shield defence and drastically cuts Max Honour.'
        }
      }
      return {
        grade: 'safe',
        buildNote: 'Safe pick — your build does not rely on Energy Shield.'
      }
    }
  },
  {
    id: 'sek-glass-shard',
    trial: 'sekhemas',
    name: 'Glass Shard',
    category: 'Major Affliction',
    effect: 'The next Boon you gain is instead converted into a random Minor Affliction.',
    evaluate: ({ traits }) => {
      if (traits && (traits.hasChaosInoculation || traits.usesEnergyShield)) {
        return {
          grade: 'killer',
          buildNote: 'Extremely dangerous for ES/CI builds — the random affliction can roll Hollow Effigy or Reduced Recovery.'
        }
      }
      return {
        grade: 'caution',
        buildNote: 'Avoid early on Floors 1–3; can cascade into unplayable afflictions if you visit the Merchant.'
      }
    }
  },
  {
    id: 'sek-hungry-fangs',
    trial: 'sekhemas',
    name: 'Hungry Fangs',
    category: 'Major Affliction',
    effect: 'Monsters remove 5% of Life, Mana and Energy Shield on Hit.',
    evaluate: ({ traits }) => {
      if (!traits || traits.usesEnergyShield || traits.hasChaosInoculation || traits.hasMindOverMatter || traits.usesMana) {
        return {
          grade: 'killer',
          buildNote: 'Multi-hit attacks shred ES, Mana, and Honour rapidly regardless of resistances.'
        }
      }
      return {
        grade: 'caution',
        buildNote: 'Dangerous in dense Chalice/Ritual rooms with fast-hitting monsters.'
      }
    }
  },
  {
    id: 'sek-reduced-recovery',
    trial: 'sekhemas',
    name: 'Withered Touch (Reduced Recovery)',
    category: 'Major Affliction',
    effect: '50% less Life, Mana and Energy Shield Recovery Rate (including flasks & regen).',
    evaluate: ({ traits }) => {
      if (
        !traits ||
        traits.usesEnergyShield ||
        traits.hasChaosInoculation ||
        traits.usesMana ||
        traits.hasMindOverMatter ||
        traits.usesLifeRegen
      ) {
        return {
          grade: 'killer',
          buildNote: 'Cripples ES recharge, Mana sustain, and Life regen on Zarokh and Floor 3–4 rooms.'
        }
      }
      return {
        grade: 'caution',
        buildNote: 'Slows flask recovery during prolonged boss fights.'
      }
    }
  },
  {
    id: 'sek-reduced-evasion',
    trial: 'sekhemas',
    name: 'Blinding Smoke (Reduced Evasion / Blind)',
    category: 'Minor Affliction',
    effect: '50% reduced Evasion Rating; you are Blinded inside Trial rooms.',
    evaluate: ({ traits }) => {
      if (!traits) {
        return {
          grade: 'caution',
          buildNote: 'Run-killer for Evasion/Acrobatics builds; negligible for Armour or pure ES casters.'
        }
      }
      if (traits.usesEvasion) {
        return {
          grade: 'killer',
          buildNote: 'Guts your primary Evasion avoidance layer and massively increases Honour damage taken.'
        }
      }
      return {
        grade: 'safe',
        buildNote: 'Low impact — your build does not rely on Evasion Rating.'
      }
    }
  },
  {
    id: 'sek-reduced-armour',
    trial: 'sekhemas',
    name: 'Corrosive Touch (Reduced Armour)',
    category: 'Minor Affliction',
    effect: '50% reduced Armour across all Trial rooms.',
    evaluate: ({ traits }) => {
      if (!traits) {
        return {
          grade: 'caution',
          buildNote: 'Severe for Armour Warriors; completely free for pure ES or Evasion builds.'
        }
      }
      if (traits.usesArmour) {
        return {
          grade: 'killer',
          buildNote: 'Halves your primary Physical mitigation — causes massive Honour chunks on melee hits.'
        }
      }
      return {
        grade: 'safe',
        buildNote: 'Free affliction — your build does not depend on Armour.'
      }
    }
  },
  {
    id: 'sek-deceptive-mirror',
    trial: 'sekhemas',
    name: 'Deceptive Mirror',
    category: 'Major Affliction',
    effect: 'You are not always taken to the room you select on the Trial Map.',
    evaluate: () => ({
      grade: 'killer',
      buildNote: 'Universally dangerous — can hijack your pathing directly into run-ending afflictions.'
    })
  },
  {
    id: 'sek-orb-of-negation',
    trial: 'sekhemas',
    name: 'Orb of Negation',
    category: 'Major Affliction',
    effect: 'Non-Unique Relics have no effect for the rest of the Trial.',
    evaluate: () => ({
      grade: 'killer',
      buildNote: 'Disables all Honour Resistance and Max Honour from Relics — multiplies Honour damage up to 4x!'
    })
  },
  {
    id: 'sek-black-smoke',
    trial: 'sekhemas',
    name: 'Black Smoke / Red Smoke',
    category: 'Major Affliction',
    effect: 'Cannot see room types or Afflictions ahead on the Trial Map.',
    evaluate: () => ({
      grade: 'killer',
      buildNote: 'Blinds your map routing — forces gambling into lethal afflictions on Floors 3–4.'
    })
  },
  {
    id: 'sek-worn-sandals',
    trial: 'sekhemas',
    name: 'Worn Sandals',
    category: 'Minor Affliction',
    effect: '25% reduced Movement Speed.',
    evaluate: ({ traits, isMelee }) => {
      if (traits?.usesEvasion || isMelee) {
        return {
          grade: 'killer',
          buildNote: 'Makes Zarokh’s Time-Freeze hourglass phase and Gauntlet traps much harder to clear.'
        }
      }
      return {
        grade: 'caution',
        buildNote: 'Avoid before Floor 4 Zarokh unless you already hold Hare Foot (+40% Movement Speed).'
      }
    }
  },
  {
    id: 'sek-fiendish-wings',
    trial: 'sekhemas',
    name: 'Fiendish Wings',
    category: 'Minor Affliction',
    effect: 'Monsters have 30% increased Attack, Cast and Movement Speed.',
    evaluate: ({ isMelee }) => ({
      grade: isMelee ? 'killer' : 'caution',
      buildNote: isMelee
        ? 'Very dangerous in melee range — tightens dodge windows on bosses and rapid-hit rares.'
        : 'Speeds up boss telegraphs (especially Ashar and Zarokh); keep distance.'
    })
  },
  {
    id: 'sek-blunt-sword',
    trial: 'sekhemas',
    name: 'Blunt Sword',
    category: 'Minor Affliction',
    effect: 'You and your Minions deal 40% less Damage.',
    evaluate: () => ({
      grade: 'caution',
      buildNote: 'Extends boss fights and raises Honour bleed risk in Hourglass rooms; skip unless over-geared.'
    })
  },
  {
    id: 'sek-deadly-traps',
    trial: 'sekhemas',
    name: 'Deadly Traps',
    category: 'Minor Affliction',
    effect: 'Traps deal 100% more Damage.',
    evaluate: () => ({
      grade: 'caution',
      buildNote: 'Avoid Gauntlet rooms if picked; manageable if you path exclusively through Chalice & Hourglass.'
    })
  },
  {
    id: 'sek-unquenchable-thirst',
    trial: 'sekhemas',
    name: 'Unquenchable Thirst',
    category: 'Minor Affliction',
    effect: 'Flasks do not refill upon completing a room.',
    evaluate: ({ traits }) => {
      const ciNoMana = Boolean(
        traits?.hasChaosInoculation && !traits.usesMana && !traits.hasMindOverMatter
      )
      return {
        grade: ciNoMana ? 'safe' : 'caution',
        buildNote: ciNoMana
          ? 'Mostly harmless for CI builds that rely on neither Life nor Mana Flasks.'
          : traits?.hasChaosInoculation
            ? 'Watch Mana Flask charges closely — CI casters/MoM builds still depend on Mana recovery.'
            : 'Watch Life and Mana Flask charges heading into Floor bosses.'
      }
    }
  },
  {
    id: 'sek-leaking-purse',
    trial: 'sekhemas',
    name: 'Leaking Purse',
    category: 'Minor Affliction',
    effect: 'Lose Sacred Water when hit by an enemy.',
    evaluate: () => ({
      grade: 'safe',
      buildNote: 'Safe throwaway affliction — does not threaten Honour or combat lethality.'
    })
  },

  /* ---------- TRIAL OF THE SEKHEMAS: BOONS ---------- */
  {
    id: 'sek-boon-hare-foot',
    trial: 'sekhemas',
    name: 'Hare Foot',
    category: 'Boon',
    effect: '40% increased Movement Speed.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'S-Tier Boon — trivializes Floor 4 Zarokh hourglass collection and Gauntlet traps.'
    })
  },
  {
    id: 'sek-boon-silver-tongue',
    trial: 'sekhemas',
    name: 'Silver Tongue',
    category: 'Boon',
    effect: 'Merchant prices are reduced by 50%.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Buy immediately on Floor 1–2 to snowball Merchant boons for the entire 4-floor run.'
    })
  },
  {
    id: 'sek-boon-all-seeing-eye',
    trial: 'sekhemas',
    name: 'All-Seeing Eye',
    category: 'Boon',
    effect: 'The entire Trial Map is revealed.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Eliminates blind-path traps and lets you route directly to Merchants & Sacred Water.'
    })
  },
  {
    id: 'sek-boon-radiant-crystal',
    trial: 'sekhemas',
    name: 'Radiant Crystal',
    category: 'Boon',
    effect: 'You and your Minions deal 50% more Damage.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Melts Floor 3–4 bosses before dangerous mechanics even loop.'
    })
  },
  {
    id: 'sek-boon-enchanted-urn',
    trial: 'sekhemas',
    name: 'Enchanted Urn',
    category: 'Boon',
    effect: '30% increased effect of your Non-Unique Relics.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Huge multiplier when your Relic locker is stacked with Honour Res, Max Honour & Merchant choices.'
    })
  },
  {
    id: 'sek-boon-moment-of-peace',
    trial: 'sekhemas',
    name: 'Moment of Peace',
    category: 'Boon',
    effect: 'You cannot take Damage until you complete the next room.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Save right before a Floor Boss (Ashar / Zarokh) for a guaranteed zero-Honour-loss kill!'
    })
  },

  /* ---------- TRIAL OF THE SEKHEMAS: ROOM & RELIC PRIORITIES ---------- */
  {
    id: 'sek-room-merchant',
    trial: 'sekhemas',
    name: 'Merchant (Balbala) Rooms',
    category: 'Room Priority',
    effect: 'Spend Sacred Water to buy Boons and restore Honour.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Top room priority whenever holding 300+ Sacred Water — always check before Floor 3–4.'
    })
  },
  {
    id: 'sek-room-chalice-hourglass',
    trial: 'sekhemas',
    name: 'Chalice & Hourglass Trials',
    category: 'Room Priority',
    effect: 'Kill marked Rares (Chalice) or survive timed waves (Hourglass).',
    evaluate: ({ isMelee }) => ({
      grade: 'safe',
      buildNote: isMelee
        ? 'Prefer Chalice over Gauntlet; kite Hourglass spawns cleanly to preserve Honour.'
        : 'Fastest, safest rooms for ranged/AoE builds — clear enemies off-screen with minimal Honour loss.'
    })
  },
  {
    id: 'sek-relic-honour-res',
    trial: 'sekhemas',
    name: 'Relics: 75% Honour Resistance Cap',
    category: 'Relic Priority',
    effect: 'Stack Honour Resistance on Urn / Amphora / Seal Relics up to the 75% cap.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Mandatory #1 Relic stat — cuts all Honour damage taken by 4x before Floor 3–4.'
    })
  },
  {
    id: 'sek-relic-max-honour',
    trial: 'sekhemas',
    name: 'Relics: Maximum Honour & Boss Damage',
    category: 'Relic Priority',
    effect: 'Pair +% Maximum Honour with +% Movement Speed, Merchant Choices, and Bosses take increased Damage.',
    evaluate: ({ traits }) => ({
      grade: 'boon',
      buildNote: traits?.usesEnergyShield
        ? 'Energy Shield scales your base Honour pool — +% Max Honour relics amplify ES builds massively.'
        : 'Stack Max Honour + Movement Speed relics to comfortably clear Zarokh on Floor 4.'
    })
  },

  /* ---------- TRIAL OF CHAOS (ULTIMATUM): MODIFIERS & ROOMS ---------- */
  {
    id: 'chaos-ruin',
    trial: 'chaos',
    name: 'Impending Doom / Stalking Shade (Ruin)',
    category: 'Ultimatum Mod',
    effect: 'Shade and special attacks inflict Ruin stacks; reaching 7 stacks instantly fails the Trial.',
    evaluate: ({ traits, isMelee }) => {
      if (isMelee && !traits?.usesEvasion) {
        return {
          grade: 'killer',
          buildNote: 'High fail risk for melee builds standing still — Shade hits bypass Armour & tankiness.'
        }
      }
      return {
        grade: 'caution',
        buildNote: 'Manageable if you keep moving; dodge Shade telegraphs strictly in Escort & Blood Circle rooms.'
      }
    }
  },
  {
    id: 'chaos-volatile-fiends',
    trial: 'chaos',
    name: 'Volatile Fiends',
    category: 'Ultimatum Mod',
    effect: 'Slain monsters detonate shortly after death for heavy area damage.',
    evaluate: ({ isMelee }) => ({
      grade: isMelee ? 'killer' : 'caution',
      buildNote: isMelee
        ? 'Run-killer in close quarters — overlapping on-death explosions chunk melee characters instantly.'
        : 'Keep kiting forward and never backtrack over fresh monster corpses.'
    })
  },
  {
    id: 'chaos-armour-break',
    trial: 'chaos',
    name: 'Armour Break / Sundered Defences',
    category: 'Ultimatum Mod',
    effect: 'Monster hits break your Armour and increase Physical damage taken.',
    evaluate: ({ traits }) => {
      if (!traits) {
        return {
          grade: 'caution',
          buildNote: 'Run-killer for Armour builds; low impact for pure ES or Evasion characters.'
        }
      }
      if (traits.usesArmour) {
        return {
          grade: 'killer',
          buildNote: 'Strips your primary Armour mitigation during high-density Chaos waves.'
        }
      }
      return {
        grade: 'safe',
        buildNote: 'Low threat — your build relies on ES or Evasion instead of Armour.'
      }
    }
  },
  {
    id: 'chaos-clouds',
    trial: 'chaos',
    name: 'Toxic / Chaos Clouds',
    category: 'Ultimatum Mod',
    effect: 'Spawns persistent ground clouds dealing heavy Chaos damage over time.',
    evaluate: ({ traits }) => {
      if (traits?.hasChaosInoculation) {
        return {
          grade: 'safe',
          buildNote: 'FREE modifier! Chaos Inoculation makes you 100% immune to Chaos Clouds.'
        }
      }
      if (traits?.usesEnergyShield) {
        return {
          grade: 'killer',
          buildNote: 'Chaos DoT bypasses or stalls ES recharge unless your Chaos Resistance is capped.'
        }
      }
      return {
        grade: 'caution',
        buildNote: 'Dangerous in Blood Circle / Survive rooms if Chaos Resistance is negative.'
      }
    }
  },
  {
    id: 'chaos-petrifying-statues',
    trial: 'chaos',
    name: 'Petrifying Statues',
    category: 'Ultimatum Mod',
    effect: 'Stone statues periodically gaze in a cone, petrifying players who remain inside.',
    evaluate: ({ isMelee }) => ({
      grade: isMelee ? 'killer' : 'caution',
      buildNote: isMelee
        ? 'Getting petrified mid-pack in melee range is almost always lethal — avoid if possible.'
        : 'Keep rotating out of statue sightlines; dangerous in tight Blood Circle rooms.'
    })
  },
  {
    id: 'chaos-blood-globules',
    trial: 'chaos',
    name: 'Blood Globules',
    category: 'Ultimatum Mod',
    effect: 'Volatile blood orbs spawn continuously, pursue you, and explode for heavy Physical/Chaos damage.',
    evaluate: ({ traits }) => ({
      grade: traits?.hasChaosInoculation ? 'caution' : 'caution',
      buildNote: 'Never stand still in Blood Circles — trigger orbs deliberately and roll away before detonation.'
    })
  },
  {
    id: 'chaos-siphoning-ring',
    trial: 'chaos',
    name: 'Siphoning Ring / Less Recovery',
    category: 'Ultimatum Mod',
    effect: 'Expanding rings drain Mana & Flask charges and cut Life/Mana/ES recovery.',
    evaluate: ({ traits }) => {
      if (traits && (traits.hasMindOverMatter || traits.usesMana || traits.usesEnergyShield)) {
        return {
          grade: 'killer',
          buildNote: 'Drains Mana & stalls ES sustain — brutal for Archmage, MoM, and ES caster builds.'
        }
      }
      return {
        grade: 'caution',
        buildNote: 'Step inside the safe inner ring or outside the outer band to avoid Mana/Flask drain.'
      }
    }
  },
  {
    id: 'chaos-escalating-damage',
    trial: 'chaos',
    name: 'Escalating Damage Taken',
    category: 'Ultimatum Mod',
    effect: 'You take increased Damage for each completed Trial of Chaos room.',
    evaluate: () => ({
      grade: 'caution',
      buildNote: 'Harmless on Room 8–10, deadly if taken on Room 1–3 before the Boss / Trialmaster!'
    })
  },
  {
    id: 'chaos-resistant-monsters',
    trial: 'chaos',
    name: 'Elementally Resistant Monsters',
    category: 'Ultimatum Mod',
    effect: 'Monsters gain +40% Elemental Resistances and Ailment Threshold.',
    evaluate: ({ traits }) => {
      if (!traits) {
        return {
          grade: 'caution',
          buildNote: 'Slows Elemental builds without Exposure/Penetration; negligible for Physical or Chaos builds.'
        }
      }
      if (traits.damageTypes.elemental) {
        return {
          grade: 'caution',
          buildNote: 'Slows clear speed on Elemental builds unless you run Exposure / Penetration / Curse.'
        }
      }
      return {
        grade: 'safe',
        buildNote: 'Free modifier for Physical, Chaos, or Bleed/Poison builds.'
      }
    }
  },
  {
    id: 'chaos-lightning-runes',
    trial: 'chaos',
    name: 'Stormcaller Runes',
    category: 'Ultimatum Mod',
    effect: 'Delayed lightning runes detonate on the ground across the arena.',
    evaluate: ({ isMelee }) => ({
      grade: isMelee ? 'caution' : 'safe',
      buildNote: isMelee
        ? 'Watch rune telegraphs during slow slam animations.'
        : 'Generally one of the safest Ultimatum picks for mobile builds — step out before the flash.'
    })
  },
  {
    id: 'chaos-room-strategy',
    trial: 'chaos',
    name: 'Chaos Rooms: Soul Cores & Escort Priority',
    category: 'Room Priority',
    effect: 'Survive, Slay Enemies, Blood Circles, Escort Idol, and Carry 3 Soul Cores.',
    evaluate: () => ({
      grade: 'boon',
      buildNote: 'Avoid stacking Petrifying Statues + Blood Globules before Blood Circles; high Movement Speed makes Soul Cores free.'
    })
  }
]

const GRADE_ORDER: Record<TrialGrade, number> = {
  killer: 0,
  caution: 1,
  boon: 2,
  safe: 3
}

export function gradeTrialsForBuild(sheet: Poe2BuildSheet | null): TrialEntry[] {
  const ctx: BuildContext = {
    traits: sheet ? deriveBuildTraits(sheet) : null,
    isMelee: sheet ? detectMelee(sheet) : false,
    buildName: sheet?.title
  }

  return TRIAL_RULES.map((rule) => {
    const { grade, buildNote } = rule.evaluate(ctx)
    return {
      id: rule.id,
      trial: rule.trial,
      name: rule.name,
      category: rule.category,
      effect: rule.effect,
      grade,
      buildNote
    }
  }).sort((a, b) => GRADE_ORDER[a.grade] - GRADE_ORDER[b.grade] || a.name.localeCompare(b.name))
}

export function buildTrialHudPinText(
  entries: TrialEntry[],
  trial: TrialKind = 'sekhemas',
  maxItems = 6
): { title: string; body: string } {
  const scoped = entries.filter((e) => e.trial === trial)
  const killers = scoped.filter((e) => e.grade === 'killer')
  const picked = (killers.length > 0 ? killers : scoped.filter((e) => e.grade === 'caution')).slice(
    0,
    Math.max(1, maxItems)
  )

  const title =
    trial === 'sekhemas'
      ? 'Sekhemas Run-Killers'
      : 'Trial of Chaos Run-Killers'

  const lines = picked.map((e) => `✕ ${e.name}`)
  const body = lines.join('\n').slice(0, 600)
  return { title, body: body || 'No critical hazards flagged.' }
}
