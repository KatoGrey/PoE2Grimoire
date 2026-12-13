// Shared Path of Exile 2 domain types consumed across main, preload, and renderer processes.
// Keep this file free of Node/Electron runtime imports so every process can import it safely.

/* ------------------------------------------------------------------ */
/* Core PoE 2 Primitives & Equipment Slots                             */
/* ------------------------------------------------------------------ */

export type Poe2Attribute = 'str' | 'dex' | 'int' | 'none'

export type Poe2Rarity = 'normal' | 'magic' | 'rare' | 'unique' | 'currency' | 'gem' | 'quest'

export type GearSlotKey =
  | 'Weapon'
  | 'Offhand'
  | 'Weapon2'
  | 'Offhand2'
  | 'Helm'
  | 'BodyArmour'
  | 'Gloves'
  | 'Boots'
  | 'Amulet'
  | 'Ring'
  | 'Ring2'
  | 'Belt'
  | 'Flask1'
  | 'Flask2'
  | 'Charm1'
  | 'Charm2'
  | 'Charm3'

export const GEAR_SLOT_KEYS: readonly GearSlotKey[] = [
  'Weapon',
  'Offhand',
  'Weapon2',
  'Offhand2',
  'Helm',
  'BodyArmour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring',
  'Ring2',
  'Belt',
  'Flask1',
  'Flask2',
  'Charm1',
  'Charm2',
  'Charm3'
]

export const GEAR_SLOT_LABELS: Record<GearSlotKey, string> = {
  Weapon: 'Weapon I',
  Offhand: 'Off-Hand I',
  Weapon2: 'Weapon II',
  Offhand2: 'Off-Hand II',
  Helm: 'Helmet',
  BodyArmour: 'Body Armour',
  Gloves: 'Gloves',
  Boots: 'Boots',
  Amulet: 'Amulet',
  Ring: 'Ring 1',
  Ring2: 'Ring 2',
  Belt: 'Belt',
  Flask1: 'Life Flask',
  Flask2: 'Mana Flask',
  Charm1: 'Charm 1',
  Charm2: 'Charm 2',
  Charm3: 'Charm 3'
}

export type Poe2GameDataKind =
  | 'data'
  | 'tree'
  | 'endgame'
  | 'gemAcquisition'
  | 'tradeStats'
  | 'uniques'

/* ------------------------------------------------------------------ */
/* Maxroll PoE 2 Planner Raw Payload Types                             */
/* ------------------------------------------------------------------ */

export interface Poe2PriorityStatRaw {
  id: string
  min?: number
  max?: number
  weight?: number
  value?: number
  rank?: number
  text?: string
  [key: string]: unknown
}

export interface Poe2PlannerItem {
  id?: string | number
  base?: string
  name?: string
  unique?: string
  ilvl?: number
  quality?: number
  rarity?: number | string
  flags?: number | Record<string, unknown> | string[]
  sockets?: Array<string | { id?: string; item?: string; rune?: string }>
  runes?: string[]
  anoint?: number | string
  implicits?: Array<string | Record<string, unknown>>
  explicits?: Array<string | Record<string, unknown>>
  mods?: Array<string | Record<string, unknown>> | Record<string, unknown>
  stats?: Record<string, unknown> | Array<Record<string, unknown>>
  corrupted?: boolean
  [key: string]: unknown
}

export interface Poe2PlannerEquipmentVariantRaw {
  name?: string
  items?: Record<string, string | number>
  priority?: Record<
    string,
    {
      required?: Array<string | Poe2PriorityStatRaw>
      optional?: Array<string | Poe2PriorityStatRaw>
    }
  >
  [key: string]: unknown
}

export interface Poe2PlannerSkillGemEntryRaw {
  id?: string
  level?: number
  quality?: number
  corrupted?: boolean
  sockets?: number
  weaponSet?: 1 | 2 | 'both'
  enabled?: boolean
  [key: string]: unknown
}

export interface Poe2PlannerSkillGroupRaw {
  gems?: Array<string | Poe2PlannerSkillGemEntryRaw>
  weaponSet?: 1 | 2 | 'both'
  weaponSets?: number[]
  sockets?: number
  note?: string
  enabled?: boolean
  [key: string]: unknown
}

export interface Poe2PlannerSkillStepRaw {
  name?: string
  minLevel?: number
  skills?: Poe2PlannerSkillGroupRaw[]
  [key: string]: unknown
}

export type PassiveAllocationRaw = number | { id: number; set?: number }
export type PassiveHistoryRaw = (PassiveAllocationRaw | Poe2PlannerPassiveHistoryStepRaw)[]

export interface Poe2PlannerPassiveHistoryStepRaw {
  name?: string
  add?: PassiveAllocationRaw[]
  remove?: PassiveAllocationRaw[]
  set1?: number[]
  set2?: number[]
  [key: string]: unknown
}

export interface Poe2PlannerPassiveVariantRaw {
  name?: string
  history?: PassiveHistoryRaw
  attributes?: Record<string, 0 | 1 | 2 | 'str' | 'dex' | 'int'>
  jewels?: Record<string, string | number>
  masteries?: Record<string, number | string>
  notes?: unknown
  [key: string]: unknown
}

export interface Poe2PlannerVariant {
  name: string
  class?: string | number
  ascendancy?: string | number
  level?: number
  hidden?: boolean
  gggBuildId?: string
  equipment?: {
    variants?: Poe2PlannerEquipmentVariantRaw[]
    items?: Record<string, string | number>
    priority?: Poe2PlannerEquipmentVariantRaw['priority']
    [key: string]: unknown
  }
  skills?: {
    steps?: Poe2PlannerSkillStepRaw[]
    [key: string]: unknown
  }
  passives?: {
    variants?: Poe2PlannerPassiveVariantRaw[]
    history?: PassiveHistoryRaw
    attributes?: Record<string, 0 | 1 | 2 | 'str' | 'dex' | 'int'>
    jewels?: Record<string, string | number>
    masteries?: Record<string, number | string>
    [key: string]: unknown
  }
  atlas?: {
    variants?: Array<{
      name?: string
      nodes?: number[]
      history?: Array<{ add?: number[]; remove?: number[] }>
      [key: string]: unknown
    }>
    [key: string]: unknown
  }
  questMods?: Record<string, unknown> | Array<Record<string, unknown>>
  skillRotations?: Array<{
    name?: string
    title?: string
    description?: string
    skills?: string[]
    steps?: Array<string | { skill?: string; skillId?: string; note?: string }>
    [key: string]: unknown
  }>
  notes?: Record<string, unknown>
  [key: string]: unknown
}

export interface Poe2PlannerData {
  profiles: Poe2PlannerVariant[]
  items: Record<string, Poe2PlannerItem>
  activeProfile?: number
  lootfilterLinks?: Array<string | { name?: string; url?: string; strictness?: string }>
  globalNotes?: Record<string, unknown>
  noteLists?: Record<string, unknown>
  [key: string]: unknown
}

export interface Poe2PlannerProfile {
  id: string
  name: string
  class?: string
  ascendancy?: string
  date?: string
  patch?: string
  category?: string
  user?: { username?: string }
  data: Poe2PlannerData
}

/* ------------------------------------------------------------------ */
/* Normalized Skills, Support Gems & Rotations                         */
/* ------------------------------------------------------------------ */

export type GemKind = 'active' | 'spirit' | 'meta' | 'support'

export interface GemRef {
  /** Ordinary support that can be linked independently on multiple skills. */
  reusableSupport?: boolean
  id: string
  name: string
  kind: GemKind
  attribute: Poe2Attribute
  level?: number
  quality?: number
  corrupted?: boolean
  spiritCost?: number
  /** Support gem tier (I = 1, II = 2, III = 3). */
  tier?: 1 | 2 | 3
  /** Uncut Skill/Spirit Gem level or Uncut Support tier required to engrave this gem. */
  uncutTier?: number
  requiredLevel?: number
  icon?: string
  tags?: string[]
  description?: string
}

export interface SkillGroup {
  /** Stable identifier for checklist persistence (e.g. step:group:activeId). */
  id: string
  active: GemRef
  /** Linked Support Gems in socket priority order (Sockets 1..5). */
  supports: GemRef[]
  weaponSet: 1 | 2 | 'both'
  sockets?: number
  note?: string
  enabled?: boolean
}

export interface SkillStep {
  index: number
  name: string
  minLevel?: number
  maxLevel?: number
  groups: SkillGroup[]
  totalSpirit: number
}

export interface SkillRotation {
  skillId?: string
  skillName: string
  note?: string
}

export interface SkillRotationGroup {
  title: string
  description?: string
  steps: SkillRotation[]
}

/* ------------------------------------------------------------------ */
/* Normalized Gear, Priority Stats, Anoints & Build Sheet              */
/* ------------------------------------------------------------------ */

export interface PriorityStat {
  id: string
  label: string
  required: boolean
  rank: number
  min?: number
  statKey?: string
  tradeStatId?: string
}

export interface AnointRecipe {
  passiveId: number
  passiveName: string
  /** Three Distilled Emotions required to anoint this notable. */
  emotions: string[]
  stats?: string[]
}

export interface Poe2GearItem {
  slot: GearSlotKey
  slotLabel: string
  /** Stable checklist identity for this loadout's target in the slot. */
  targetId?: string
  itemId?: string
  itemClass?: string
  name: string
  baseType?: string
  rarity: Poe2Rarity
  ilvl?: number
  quality?: number
  corrupted?: boolean
  icon?: string
  implicits: string[]
  explicits: string[]
  enchants: string[]
  runes: Array<{ id: string; name: string; effect?: string; icon?: string }>
  sockets: number
  anoint?: AnointRecipe
  priority: {
    required: PriorityStat[]
    optional: PriorityStat[]
  }
  weaponSet?: 1 | 2
  flavor?: string
  notes?: string
}

export type Poe2JewelItem = Omit<Poe2GearItem, 'slot' | 'weaponSet' | 'anoint'> & {
  slot: 'Jewel'
  /** Passive tree socket node ID holding this jewel, when placed on the tree. */
  nodeId?: number
}

export interface QuestRewardEntry {
  id: string
  act: string
  quest: string
  choice: string
  reward: string
}

export interface ShoppingList {
  uncutSkillGems: Array<{
    gemId: string
    name: string
    uncutLevel: number
    attribute: Poe2Attribute
    usedInStep?: string
    icon?: string
  }>
  uncutSpiritGems: Array<{
    gemId: string
    name: string
    uncutLevel: number
    spiritCost?: number
    attribute: Poe2Attribute
    usedInStep?: string
    icon?: string
  }>
  uncutSupportGems: Array<{
    gemId: string
    name: string
    tier: 1 | 2 | 3
    attribute: Poe2Attribute
    forSkills: string[]
    icon?: string
  }>
  uniques: Array<{
    slot: GearSlotKey | 'Jewel'
    name: string
    baseType?: string
    icon?: string
  }>
  runes: Array<{
    id: string
    name: string
    count: number
    slots: GearSlotKey[]
    icon?: string
  }>
  emotions: Array<{
    name: string
    count: number
    forAnoint?: string
  }>
  rareBases: Array<{
    slot: GearSlotKey
    baseType: string
    priorityPreview: string[]
  }>
}

export interface Poe2BuildVariantRef {
  index: number
  name: string
  level?: number
  ascendancy?: string
}

export interface Poe2BuildSheet {
  gearStage?:string
  treeStage?:string
  key: string
  plannerId?: string
  title: string
  author?: string
  className: string
  ascendancy?: string
  level: number
  patch?: string
  updated?: string
  variantIndex: number
  variantName: string
  variants: Poe2BuildVariantRef[]
  gggBuildId?: string
  lootfilterLinks: Array<{ name: string; url: string }>
  skillSteps: SkillStep[]
  /** Support gem ID -> active skill names using that support in the final/active step. */
  duplicateSupports: Record<string, string[]>
  rotations: SkillRotationGroup[]
  gear: Poe2GearItem[]
  jewels: Poe2JewelItem[]
  spiritBudget: { total: number; reserved: number }
  passivesSummary: {
    totalPoints: number
    ascendancyPoints: number
    weaponSet1Points: number
    weaponSet2Points: number
    keystones: string[]
    notables: string[]
    attributePicks: { str: number; dex: number; int: number }
    allocatedIds?: number[]
  }
  atlasNodes: Array<{ id: number; name: string; stats?: string[] }>
  questRewards: QuestRewardEntry[]
  shoppingList: ShoppingList
  notes: {
    summary?: string
    leveling?: string
    gear?: string
    skills?: string
    passives?: string
    endgame?: string
  }
  warnings: string[]
}

/* ------------------------------------------------------------------ */
/* Passive Tree View Model                                             */
/* ------------------------------------------------------------------ */

export type PassiveNodeKind =
  | 'small'
  | 'notable'
  | 'keystone'
  | 'ascendancy'
  | 'ascendancyStart'
  | 'classStart'
  | 'jewel'
  | 'mastery'

export type PassiveTreeMode='main'|'atlas'
export interface PassiveNodeView {
  flavourText?:string
  id: number
  name: string
  kind: PassiveNodeKind
  x: number
  y: number
  stats: string[]
  icon?: string
  ascendancyName?: string
  taken: boolean
  /** Weapon Set I or II when allocated as a weapon-set split node. */
  weaponSet?: 1 | 2
  /** 1-based allocation order from history replay. */
  order?: number
  /** Index of the history step that allocated this node. */
  stepIndex?: number
  /** Chosen attribute on selectable travel nodes. */
  attributeChoice?: Exclude<Poe2Attribute, 'none'>
  jewelItem?: string
}

export interface PassiveEdgeView {
  from: number
  to: number
  taken: boolean
  weaponSet?: 1 | 2
  curved?: boolean
  groupX?: number
  groupY?: number
  radius?: number
  startAngle?: number
  endAngle?: number
}

export interface PassiveStepSummary {
  additions?: {id:number; weaponSet?:1|2}[]
  refunds?: number[]
  index: number
  name: string
  addedCount: number
  removedCount: number
  cumulativePoints: number
  keyNodes: string[]
}

export interface PassiveTreeViewModel {
  nodes: PassiveNodeView[]
  edges: PassiveEdgeView[]
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
  steps: PassiveStepSummary[]
  activeStepIndex: number
  allocatedIds: number[]
  allocationOrder: number[]
  weaponSet1Ids: number[]
  weaponSet2Ids: number[]
  ascendancyName?: string
  ascendancyBounds?: { minX: number; maxX: number; minY: number; maxY: number }
  totalPoints: number
  ascendancyPoints: number
  attributeTotals: { str: number; dex: number; int: number }
}

/* ------------------------------------------------------------------ */
/* Variant Diff                                                        */
/* ------------------------------------------------------------------ */

export interface VariantDiff {
  fromName: string
  toName: string
  fromIndex: number
  toIndex: number
  gearChanged: Array<{ slot: GearSlotKey; slotLabel: string; from?: string; to?: string }>
  skillsAdded: string[]
  skillsRemoved: string[]
  supportsAdded: Array<{ skill: string; support: string }>
  supportsRemoved: Array<{ skill: string; support: string }>
  passivesAdded: number[]
  passivesRemoved: number[]
  notablesAdded: string[]
  notablesRemoved: string[]
}

/* ------------------------------------------------------------------ */
/* PoE 2 Clipboard Parser Types (Ctrl+C / Ctrl+Alt+C / Ctrl+D)         */
/* ------------------------------------------------------------------ */

export interface AdvancedAffixInfo {
  prefixes: Array<{ name?: string; tier?: number; text: string }>
  suffixes: Array<{ name?: string; tier?: number; text: string }>
  maxPrefixes: number
  maxSuffixes: number
  openPrefixes: number
  openSuffixes: number
}

export interface ParsedEquipment {
  kind: 'equipment'
  raw: string
  itemClass: string
  rarity: Poe2Rarity
  name: string
  baseType: string
  slotCandidates: GearSlotKey[]
  ilvl?: number
  quality?: number
  sockets: number
  runes: string[]
  enchants: string[]
  anoint?: string
  requirements: { level?: number; str?: number; dex?: number; int?: number }
  implicits: string[]
  explicits: string[]
  fractured: string[]
  desecrated: string[]
  corrupted: boolean
  unidentified?: boolean
  mirrored?: boolean
  advancedAffixes?: AdvancedAffixInfo
  weaponDps?: {
    physical: number
    elemental: number
    chaos: number
    total: number
    aps: number
    critChance?: number
  }
  defences?: {
    armour?: number
    evasion?: number
    energyShield?: number
    block?: number
  }
  resistances?: {
    fire?: number
    cold?: number
    lightning?: number
    chaos?: number
  }
  attributes?: {
    str?: number
    dex?: number
    int?: number
  }
  spirit?: number
}

export interface ParsedSkillGem {
  kind: 'skill_gem'
  raw: string
  name: string
  gemKind: 'active' | 'spirit' | 'meta'
  level: number
  quality: number
  corrupted: boolean
  spiritCost?: number
  sockets?: number
  gemTags: string[]
  requirements?: { level?: number; str?: number; dex?: number; int?: number }
  isSupport: false
}

export interface ParsedSupportGem {
  kind: 'support_gem'
  raw: string
  name: string
  level?: number
  quality: number
  corrupted: boolean
  tier?: 1 | 2 | 3
  gemTags: string[]
  requirements?: { level?: number; str?: number; dex?: number; int?: number }
  isSupport: true
}

export interface ParsedUncutGem {
  kind: 'uncut_gem'
  raw: string
  name: string
  uncutKind: 'skill' | 'support' | 'spirit'
  /** Gem level for Uncut Skill/Spirit Gems, or Support Tier (1..3) for Uncut Support Gems. */
  level: number
}

export interface ParsedWaystone {
  kind: 'waystone'
  raw: string
  name: string
  baseType: string
  rarity: Poe2Rarity
  tier: number
  ilvl?: number
  corrupted: boolean
  waystoneDropChance?: number
  mods: string[]
  prefixesCount?: number
  suffixesCount?: number
}

export interface ParsedCurrency {
  kind: 'currency'
  raw: string
  name: string
  itemClass: string
  stackSize?: number
  maxStackSize?: number
  description?: string
}

export type ParsedClipboardEntry =
  | ParsedEquipment
  | ParsedSkillGem
  | ParsedSupportGem
  | ParsedUncutGem
  | ParsedWaystone
  | ParsedCurrency

/* ------------------------------------------------------------------ */
/* Live Advice & Verdict Models                                        */
/* ------------------------------------------------------------------ */

export interface GemAdvice {
  kind: 'skill_gem' | 'support_gem' | 'uncut_gem'
  headline: string
  subheadline?: string
  stepName?: string
  inBuild: boolean
  skillName?: string
  gemId?: string
  weaponSet?: 1 | 2 | 'both'
  spiritCost?: number
  recommendedSupports?: Array<{
    id: string
    name: string
    attribute: Poe2Attribute
    tier?: 1 | 2 | 3
    checked: boolean
    socketIndex: number
    alsoUsedOn?: string[]
    icon?: string
  }>
  uncutRecommendations?: Array<{
    gemId: string
    name: string
    kind: GemKind
    attribute: Poe2Attribute
    requiredLevel?: number
    tier?: 1 | 2 | 3
    targetSkill?: string
    priority: 'primary' | 'secondary' | 'optional'
    checked: boolean
    reason: string
    icon?: string
  }>
  usedBySkills?: Array<{
    skillId: string
    skillName: string
    weaponSet: 1 | 2 | 'both'
    checked: boolean
    socketIndex: number
  }>
  warnings: string[]
  note?: string
}

export type VerdictKind = 'upgrade' | 'craft' | 'sidegrade' | 'sell'

export interface ItemVerdict {
  verdict: VerdictKind
  headline: string
  /** Normalized 0..100 match score against the build slot's priority stats and base/unique target. */
  score: number
  slot?: GearSlotKey
  slotLabel?: string
  item: ParsedEquipment
  targetName?: string
  isTargetUnique?: boolean
  matchedRequired: PriorityStat[]
  missingRequired: PriorityStat[]
  matchedOptional: PriorityStat[]
  deltas?: {
    fireRes?: number
    coldRes?: number
    lightningRes?: number
    chaosRes?: number
    str?: number
    dex?: number
    int?: number
    dpsDeltaPct?: number
    esDelta?: number
    armourDelta?: number
    evasionDelta?: number
  }
  warnings: string[]
  craftingHint?: string
  reasons: string[]
  canEquip: boolean
}

export type WaystoneRisk = 'safe' | 'caution' | 'avoid'

export interface WaystoneVerdict {
  risk: WaystoneRisk
  headline: string
  waystone: ParsedWaystone
  flaggedMods: Array<{
    mod: string
    severity: 'caution' | 'avoid'
    reason: string
    source: 'build' | 'ee2' | 'general'
  }>
  safeCount: number
}

/* ------------------------------------------------------------------ */
/* Exiled Exchange 2 Bridge, Companion & Sidecar Bubble                */
/* ------------------------------------------------------------------ */

export interface Ee2MapStat {
  matcher: string
  decision: 'danger' | 'warning' | 'desirable' | 'seen'
  raw?: string
}

export interface Ee2ConfigSummary {
  configPath: string
  leagueId?: string
  windowTitle?: string
  overlayKey?: string
  priceCheckHotkeys: string[]
  hotkeys: string[]
  restoreClipboard: boolean
  mapStats: Ee2MapStat[]
  loadedAt: number
}

export interface HotkeyConflict {
  grimoireAction: string
  hotkey: string
  ee2Label: string
}

export interface Ee2Status {
  detected: boolean
  config: Ee2ConfigSummary | null
  conflicts: HotkeyConflict[]
  lastClipboardAt?: number
  lastSource?: ClipboardSource
}

export type ClipboardSource = 'ee2-ctrl-d' | 'ctrl-c'
export type ItemCheckSource = ClipboardSource | 'paste'

export type CompanionMode = 'skills' | 'passives'

export interface CompanionState {
  visible: boolean
  mode: CompanionMode
  guideKey?: string
  buildTitle?: string
  variantName?: string
  characterLevel?: number
  stepIndex: number
  totalSteps: number
  skillStep?: SkillStep
  checkedGems: Record<string, boolean>
  duplicateSupports: Record<string, string[]>
  passivePosition?: {id:number;name:string;order:number;total:number;confirmed:boolean;icon?:string;visit?:number}
  passiveRefunds?: string[]
  passiveNextSteps?: Array<{
    visit?:number
    icon?:string
    id: number
    name: string
    kind: PassiveNodeKind
    stats: string[]
    order: number
    attributeChoice?: Exclude<Poe2Attribute, 'none'>
    weaponSet?: 1 | 2
  }>
  nextNotable?: { id: number; name: string; stepsAway: number; stats: string[] }
  nextKeystone?: { id: number; name: string; stepsAway: number; stats: string[] }
}

export interface PriceInfo extends Partial<import('./price').PriceDetails> {
  exchange?: { hour: number; rows: Array<{ unit: string } & import('./exchange').ExchangeRate> }
  asking?: {unit:string;amount:number;quantity:number}
  league: string
  status: 'loading' | 'unavailable' | 'missing' | 'quoted'
  stack?: number
  low?: number
  high?: number
  unit?: string
  fetched?: number
}

export interface InlayHint {
  field?: import('./field-read').FieldRead
  readQuality?: string
  name: string
  caption: string
  icon?: string
  detail?: string
  tone?: 'good' | 'warn' | 'bad'
  links?: Array<{ name: string; icon?: string; socket?: number }>
}

export type BubblePayload = { copied?: ParsedClipboardEntry; price?: PriceInfo; icon?: string } & (
  | {
      id: string
      at: number
      source: ItemCheckSource | 'hover'
      side: 'left' | 'right'
      kind: 'inlay'
      hint: InlayHint
    }
  | {
      id: string
      at: number
      source: ItemCheckSource
      side: 'left' | 'right'
      kind: 'equipment'
      verdict: ItemVerdict
    }
  | {
      id: string
      at: number
      source: ItemCheckSource
      side: 'left' | 'right'
      kind: 'gem'
      entry: ParsedSkillGem | ParsedSupportGem | ParsedUncutGem
      advice: GemAdvice
    }
  | {
      id: string
      at: number
      source: ItemCheckSource
      side: 'left' | 'right'
      kind: 'waystone'
      verdict: WaystoneVerdict
    }
)
