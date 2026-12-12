// Pure Path of Building (PoE 2) share-code & XML build importer.
// Uses only Node built-in modules (`node:crypto`, `node:fs`, `node:os`, `node:path`, `node:zlib`) — zero external XML packages.

import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { inflateSync } from 'node:zlib'
import type {
  GearSlotKey,
  PassiveAllocationRaw,
  Poe2PlannerEquipmentVariantRaw,
  Poe2PlannerItem,
  Poe2PlannerPassiveVariantRaw,
  Poe2PlannerSkillGemEntryRaw,
  Poe2PlannerSkillGroupRaw,
  Poe2PlannerSkillStepRaw,
  Poe2PlannerVariant,
  Poe2Rarity
} from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'
import type { GameDataLookup } from '../gamedata/lookup'
import { humanizeMetadataId, resolvePoe2Ascendancy } from '../gamedata/lookup'
import { parsePoe2Clipboard } from '../poe2/clipboard-parser'

export const MAX_POB2_XML_BYTES = 2 * 1024 * 1024
const MAX_POB2_ENCODED_CHARS = 3 * 1024 * 1024
const MAX_XML_NODES = 50_000
const MAX_XML_DEPTH = 32
const MAX_LOCAL_BUILDS = 200

export interface Pob2ImportStats {
  passives: number
  skills: number
  items: number
}

export interface Pob2ImportResult {
  doc: GuideDoc
  warnings: string[]
  stats: Pob2ImportStats
}

export interface LocalPob2BuildEntry {
  name: string
  path: string
  modifiedAt: number
}

/* ------------------------------------------------------------------ */
/* Safe Bounded XML Parser (Zero External Dependencies)                */
/* ------------------------------------------------------------------ */

interface XmlNode {
  tag: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

function unescapeXml(raw: string): string {
  if (!raw.includes('&')) return raw
  return raw.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (m, hex, dec, named) => {
    if (named === 'amp') return '&'
    if (named === 'lt') return '<'
    if (named === 'gt') return '>'
    if (named === 'quot') return '"'
    if (named === 'apos') return "'"
    const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10)
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return m
    try {
      return String.fromCodePoint(code)
    } catch {
      return m
    }
  })
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = Object.create(null)
  const re = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y
  while (re.lastIndex < raw.length) {
    const match = re.exec(raw)
    if (!match || Object.hasOwn(attrs, match[1])) {
      throw new Error('Malformed PoB2 XML: invalid or duplicate attribute.')
    }
    const key = match[1]
    const val = match[2] ?? match[3] ?? ''
    attrs[key] = unescapeXml(val)
  }
  return attrs
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { tag: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  let pos = 0
  let nodeCount = 0
  const len = xml.length

  while (pos < len) {
    const lt = xml.indexOf('<', pos)
    if (lt < 0) {
      const tail = xml.slice(pos)
      if (tail) stack[stack.length - 1].text += unescapeXml(tail)
      break
    }

    if (lt > pos) {
      stack[stack.length - 1].text += unescapeXml(xml.slice(pos, lt))
    }

    // Comment <!-- ... -->
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4)
      if (end < 0) throw new Error('Malformed PoB2 XML: unclosed comment.')
      pos = end + 3
      continue
    }

    // CDATA <![CDATA[ ... ]]>
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9)
      if (end < 0) throw new Error('Malformed PoB2 XML: unclosed CDATA section.')
      stack[stack.length - 1].text += xml.slice(lt + 9, end)
      pos = end + 3
      continue
    }

    // Processing instruction <?xml ... ?> or <!DOCTYPE ...>
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2)
      if (end < 0) throw new Error('Malformed PoB2 XML: unclosed XML header.')
      pos = end + 2
      continue
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2)
      if (end < 0) throw new Error('Malformed PoB2 XML: unclosed declaration.')
      pos = end + 1
      continue
    }

    // Find tag closing `>` respecting quoted attributes
    let gt = lt + 1
    let quote: string | null = null
    while (gt < len) {
      const ch = xml[gt]
      if (quote) {
        if (ch === quote) quote = null
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === '>') {
        break
      }
      gt++
    }
    if (gt >= len) throw new Error('Malformed PoB2 XML: unclosed tag.')

    const inside = xml.slice(lt + 1, gt).trim()
    pos = gt + 1
    if (!inside) throw new Error('Malformed PoB2 XML: empty tag.')

    // Closing tag </Tag>
    if (inside.startsWith('/')) {
      const closeTag = inside.slice(1).trim()
      if (stack.length === 1 || stack[stack.length - 1].tag !== closeTag) {
        throw new Error('Malformed PoB2 XML: mismatched closing tag.')
      }
      stack.pop()
      continue
    }

    const selfClosing = inside.endsWith('/')
    const body = selfClosing ? inside.slice(0, -1).trim() : inside
    const spaceIdx = body.search(/[\s/]/)
    const tag = spaceIdx < 0 ? body : body.slice(0, spaceIdx)
    if (!/^[A-Za-z_][\w:.-]*$/.test(tag)) throw new Error('Malformed PoB2 XML: invalid tag.')

    nodeCount++
    if (nodeCount > MAX_XML_NODES) {
      throw new Error('PoB2 XML is too complex to import safely.')
    }

    const attrRaw = spaceIdx < 0 ? '' : body.slice(spaceIdx)
    const node: XmlNode = {
      tag,
      attrs: attrRaw ? parseAttributes(attrRaw) : {},
      children: [],
      text: ''
    }
    stack[stack.length - 1].children.push(node)

    if (!selfClosing) {
      if (stack.length >= MAX_XML_DEPTH) {
        throw new Error('PoB2 XML nesting depth exceeds safe limit.')
      }
      stack.push(node)
    }
  }

  if (stack.length !== 1) throw new Error('Malformed PoB2 XML: unclosed tag.')
  if (root.children.length !== 1 || root.text.trim()) {
    throw new Error('Malformed PoB2 XML: expected a single build.')
  }
  return root
}

function findChild(node: XmlNode | undefined, tag: string): XmlNode | undefined {
  return node?.children.find((c) => c.tag === tag)
}

function findChildren(node: XmlNode | undefined, tag: string): XmlNode[] {
  return node ? node.children.filter((c) => c.tag === tag) : []
}

/* ------------------------------------------------------------------ */
/* Step 1: Decode Share Code or Validate Raw PoB2 XML                  */
/* ------------------------------------------------------------------ */

function looksLikePobXml(text: string): boolean {
  return /<\s*PathOfBuilding2?\b/i.test(text)
}

/**
 * Decode either raw PoB2 XML (`<PathOfBuilding>` / `<PathOfBuilding2>`) or a
 * zlib-compressed base64/base64url PoB2 share code with a strict 2 MiB output cap.
 */
export function decodePob2Code(codeOrXml: string): string {
  if (typeof codeOrXml !== 'string') {
    throw new Error('Paste a Path of Building (PoE 2) share code or XML.')
  }
  const trimmed = codeOrXml.replace(/^\uFEFF/, '').trim()
  if (!trimmed) {
    throw new Error('Paste a Path of Building (PoE 2) share code or XML.')
  }

  // Raw XML path
  if (trimmed.startsWith('<')) {
    if (Buffer.byteLength(trimmed, 'utf8') > MAX_POB2_XML_BYTES) {
      throw new Error('PoB2 XML exceeds the 2 MiB safety limit.')
    }
    if (!looksLikePobXml(trimmed)) {
      throw new Error('That XML does not appear to be a Path of Building build.')
    }
    return trimmed
  }

  // Base64 / base64url compressed share-code path
  const compact = trimmed.replace(/\s+/g, '')
  if (compact.length > MAX_POB2_ENCODED_CHARS) {
    throw new Error('PoB2 share code exceeds the 2 MiB safety limit.')
  }
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) {
    throw new Error('Invalid Path of Building share code.')
  }

  let normalized = compact.replace(/-/g, '+').replace(/_/g, '/')
  const rem = normalized.length % 4
  if (rem === 1) {
    throw new Error('Invalid Path of Building share code.')
  }
  if (rem > 0) {
    normalized += '='.repeat(4 - rem)
  }

  const compressed = Buffer.from(normalized, 'base64')
  if (compressed.length === 0) {
    throw new Error('Invalid Path of Building share code.')
  }

  let inflated: Buffer
  try {
    inflated = inflateSync(compressed, { maxOutputLength: MAX_POB2_XML_BYTES })
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code
    const msg = (err as Error)?.message ?? ''
    if (code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|too large|length/i.test(msg)) {
      throw new Error('PoB2 code exceeds the 2 MiB decompressed size limit.')
    }
    throw new Error('Invalid or corrupted Path of Building share code.')
  }

  if (inflated.byteLength > MAX_POB2_XML_BYTES) {
    throw new Error('PoB2 code exceeds the 2 MiB decompressed size limit.')
  }

  const xml = inflated.toString('utf8').replace(/^\uFEFF/, '').trim()
  if (!looksLikePobXml(xml)) {
    throw new Error('Decoded data is not a Path of Building build.')
  }
  return xml
}

/* ------------------------------------------------------------------ */
/* Passive Tree Spec & URL Fallback Parsing                            */
/* ------------------------------------------------------------------ */

function parseNodeIdList(raw: string | undefined): number[] {
  if (!raw) return []
  const out: number[] = []
  const seen = new Set<number>()
  for (const part of raw.split(/[\s,]+/)) {
    if (!part) continue
    const n = Number.parseInt(part, 10)
    if (Number.isSafeInteger(n) && n > 0 && !seen.has(n)) {
      seen.add(n)
      out.push(n)
    }
  }
  return out
}

function decodeTreeUrlNodes(rawUrl: string): number[] {
  const trimmed = rawUrl.trim()
  if (!trimmed) return []

  // Optional query-string `?nodes=1,2,3`
  const qMatch = /[?&#]nodes=([0-9,]+)/i.exec(trimmed)
  if (qMatch) return parseNodeIdList(qMatch[1])

  // Extract trailing path segment (base64url binary tree payload)
  const cleanUrl = trimmed.split(/[?#]/, 1)[0].replace(/\/+$/, '')
  const slash = cleanUrl.lastIndexOf('/')
  const seg = slash >= 0 ? cleanUrl.slice(slash + 1) : cleanUrl
  if (!seg || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(seg)) return []

  let b64 = seg.replace(/-/g, '+').replace(/_/g, '/')
  const rem = b64.length % 4
  if (rem === 1) return []
  if (rem > 0) b64 += '='.repeat(4 - rem)

  const buf = Buffer.from(b64, 'base64')
  if (buf.length < 8) return []

  const version = buf.readUInt32BE(0)
  const nodes: number[] = []
  const seen = new Set<number>()
  const push = (id: number): void => {
    if (id > 0 && !seen.has(id)) {
      seen.add(id)
      nodes.push(id)
    }
  }

  if ((version === 5 || version === 6) && buf.length >= 7) {
    const count = buf[6]
    const maxReadable = Math.floor((buf.length - 7) / 2)
    const n = Math.min(count, maxReadable)
    for (let i = 0; i < n; i++) {
      push(buf.readUInt16BE(7 + i * 2))
    }
    return nodes
  }

  const offset = version === 4 ? 7 : version >= 0 && version <= 3 ? 6 : -1
  if (offset < 0 || buf.length < offset + 2) return []
  for (let i = offset; i + 1 < buf.length; i += 2) {
    push(buf.readUInt16BE(i))
  }
  return nodes
}

function parseAttrOverride(raw: string | undefined): 'str' | 'dex' | 'int' | undefined {
  if (!raw) return undefined
  const s = raw.trim().toLowerCase()
  if (s === 'strength' || s === 'str') return 'str'
  if (s === 'dexterity' || s === 'dex') return 'dex'
  if (s === 'intelligence' || s === 'int') return 'int'
  return undefined
}

interface ParsedSpec {
  title: string
  ascendancy?: string
  history: PassiveAllocationRaw[]
  attributes: NonNullable<Poe2PlannerPassiveVariantRaw['attributes']>
  jewels: Record<string, string>
  nodeCount: number
}

function parseSpecs(treeNode: XmlNode | undefined, warnings: string[]): {
  specs: ParsedSpec[]
  activeSpecIndex: number
} {
  if (!treeNode) return { specs: [], activeSpecIndex: 0 }
  const rawSpecs = findChildren(treeNode, 'Spec')
  const specs: ParsedSpec[] = rawSpecs.map((spec, idx) => {
    const title = spec.attrs.title?.trim() || `Tree ${idx + 1}`
    let baseNodes = parseNodeIdList(spec.attrs.nodes)
    if (baseNodes.length === 0) {
      const urlNode = findChild(spec, 'URL')
      if (urlNode?.text) {
        baseNodes = decodeTreeUrlNodes(urlNode.text)
      }
    }

    const set1Nodes = parseNodeIdList(
      findChild(spec, 'WeaponSet1')?.attrs.nodes ?? spec.attrs.weapon1Nodes ?? spec.attrs.set1Nodes
    )
    const set2Nodes = parseNodeIdList(
      findChild(spec, 'WeaponSet2')?.attrs.nodes ?? spec.attrs.weapon2Nodes ?? spec.attrs.set2Nodes
    )
    const set1Set = new Set(set1Nodes)
    const set2Set = new Set(set2Nodes)

    const history: PassiveAllocationRaw[] = []
    const added = new Set<number>()
    for (const id of baseNodes) {
      added.add(id)
      if (set1Set.has(id) && !set2Set.has(id)) history.push({ id, set: 1 })
      else if (set2Set.has(id) && !set1Set.has(id)) history.push({ id, set: 2 })
      else history.push(id)
    }
    for (const id of set1Nodes) {
      if (!added.has(id)) {
        added.add(id)
        history.push({ id, set: 1 })
      }
    }
    for (const id of set2Nodes) {
      if (!added.has(id)) {
        added.add(id)
        history.push({ id, set: 2 })
      }
    }

    const attributes: NonNullable<Poe2PlannerPassiveVariantRaw['attributes']> = {}
    const overridesNode = findChild(spec, 'Overrides')
    for (const ov of findChildren(overridesNode, 'AttributeOverride')) {
      for (const choice of ['str', 'dex', 'int'] as const) {
        for (const id of parseNodeIdList(ov.attrs[`${choice}Nodes`])) attributes[String(id)] = choice
      }
    }
    for (const ov of findChildren(overridesNode, 'Override')) {
      const nodeId = Number.parseInt(ov.attrs.nodeId ?? '', 10)
      const choice = parseAttrOverride(ov.attrs.dn ?? ov.attrs.name ?? ov.attrs.attr)
      if (Number.isSafeInteger(nodeId) && nodeId > 0 && choice) {
        attributes[String(nodeId)] = choice
      }
    }

    const jewels: Record<string, string> = {}
    const socketsNode = findChild(spec, 'Sockets')
    for (const sock of findChildren(socketsNode, 'Socket')) {
      const nodeId = Number.parseInt(sock.attrs.nodeId ?? '', 10)
      const itemId = sock.attrs.itemId?.trim()
      if (Number.isSafeInteger(nodeId) && nodeId > 0 && itemId && itemId !== '0') {
        jewels[String(nodeId)] = itemId
      }
    }

    return {
      title,
      ascendancy: spec.attrs.ascendClassName?.trim() || spec.attrs.ascendancyInternalId?.trim() || undefined,
      history,
      attributes,
      jewels,
      nodeCount: added.size
    }
  })

  if (rawSpecs.length > 0 && specs.every((s) => s.nodeCount === 0)) {
    warnings.push('No passive tree nodes were found in this PoB2 build.')
  }

  const rawActive = Number.parseInt(treeNode.attrs.activeSpec ?? '1', 10)
  const activeSpecIndex =
    Number.isFinite(rawActive) && rawActive >= 1 && rawActive <= specs.length ? rawActive - 1 : 0

  return { specs, activeSpecIndex }
}

/* ------------------------------------------------------------------ */
/* Skills & Gems Parsing                                               */
/* ------------------------------------------------------------------ */

function resolvePobGemEntry(gem: XmlNode, lookup?: GameDataLookup) {
  const nameSpec = gem.attrs.nameSpec?.trim() ?? ''
  const gemId = gem.attrs.gemId?.trim() ?? ''
  const skillId = gem.attrs.skillId?.trim() ?? ''
  if (!nameSpec && !gemId && !skillId) return null

  // gemById also returns a synthetic fallback for unknown IDs. Ask for the
  // leaf so a metadata path in the result signals a real dictionary entry.
  const metadataGem = (leaf: string) => {
    const found = leaf ? lookup?.gemById(leaf) : undefined
    return found?.id.startsWith('Metadata/') ? found : undefined
  }
  const leaf = gemId.slice(gemId.lastIndexOf('/') + 1)
  const name = nameSpec.replace(/\s+Support(?=\s+[IV]+$|$)/i, '')
  const skill = skillId.replace(/Player(?=(?:One|Two|Three|Four|Five)?$)/, '')
  const family = skill.replace(/^Support(?:Gem)?|Support(?=(?:One|Two|Three|Four|Five)?$)/gi, '')
  const supportHint = /^Support/i.test(leaf) || family !== skill || name !== nameSpec
  // A triggered skill and its socketable gem can share a name (e.g. Spark).
  let resolved = metadataGem(leaf)
  if (!resolved && skill && !supportHint) resolved = metadataGem(`SkillGem${skill}`)
  const byName = name ? lookup?.gemByName(name) : undefined
  if (!resolved && (!supportHint || byName?.kind === 'support')) resolved = byName
  if (!resolved && supportHint && skill) {
    // SupportPiercePlayerTwo -> SupportGemPierceTwo. The gem's level is
    // independent of its tier, and is usually 1 even for higher tiers.
    resolved = metadataGem(`SupportGem${family}`)
  }
  if (!resolved && name) {
    const firstTier = lookup?.gemByName(`${name} I`)
    if (firstTier?.kind === 'support') resolved = firstTier
  }

  const level = Number.parseInt(gem.attrs.level ?? '', 10)
  const quality = Number.parseInt(gem.attrs.quality ?? '', 10)
  const entry: Poe2PlannerSkillGemEntryRaw = {
    id: resolved?.id || gemId || skillId || nameSpec,
    name: resolved?.name || nameSpec || humanizeMetadataId(gemId || skillId),
    enabled: gem.attrs.enabled !== 'false'
  }
  if (gem.attrs.corrupted === 'true') entry.corrupted = true
  if (Number.isFinite(level) && level > 0) entry.level = level
  if (Number.isFinite(quality) && quality > 0) entry.quality = quality
  return { entry, support: supportHint || resolved?.kind === 'support' }
}

function skillWeaponSet({ set1, set2, slot = '', label = '' }: XmlNode['attrs']): 1 | 2 | 'both' {
  if (set1 !== undefined || set2 !== undefined) {
    if (set1 === 'false' && set2 !== 'false') return 2
    if (set2 === 'false' && set1 !== 'false') return 1
    return 'both'
  }
  if (/swap/i.test(slot) || /weapon\s*set\s*2/i.test(label)) return 2
  if (/^weapon\s*[12]$/i.test(slot.trim()) || /weapon\s*set\s*1/i.test(label)) return 1
  return 'both'
}

function parseSkillGroups(skillNodes: XmlNode[], lookup?: GameDataLookup): Poe2PlannerSkillGroupRaw[] {
  const groups: Poe2PlannerSkillGroupRaw[] = []

  for (const skill of skillNodes) {
    if (skill.attrs.removed === 'true') continue
    const enabled = skill.attrs.enabled !== 'false'
    const label = skill.attrs.label?.trim() || undefined
    const weaponSet = skillWeaponSet(skill.attrs)
    const gemNodes = findChildren(skill, 'Gem')
    if (gemNodes.length === 0) continue

    const actives: Poe2PlannerSkillGemEntryRaw[] = []
    const supports: Poe2PlannerSkillGemEntryRaw[] = []

    for (const g of gemNodes) {
      const gem = resolvePobGemEntry(g, lookup)
      if (!gem) continue
      if (gem.support) supports.push(gem.entry)
      else actives.push(gem.entry)
    }

    for (const active of actives) {
      groups.push({
        gems: [active, ...supports],
        weaponSet,
        enabled: enabled && active.enabled !== false,
        ...(label ? { note: label } : {})
      })
    }
  }

  return groups
}

function parseSkills(skillsNode: XmlNode | undefined, lookup?: GameDataLookup): {
  steps: Poe2PlannerSkillStepRaw[]
  totalGroups: number
} {
  if (!skillsNode) return { steps: [], totalGroups: 0 }

  const skillSets = findChildren(skillsNode, 'SkillSet')
  const steps: Poe2PlannerSkillStepRaw[] = []

  if (skillSets.length > 0) {
    skillSets.forEach((setNode, idx) => {
      const name = setNode.attrs.title?.trim() || `Skill Set ${idx + 1}`
      const skills = parseSkillGroups(findChildren(setNode, 'Skill'), lookup)
      steps.push({ name, skills })
    })
  } else {
    const directSkills = parseSkillGroups(findChildren(skillsNode, 'Skill'), lookup)
    if (directSkills.length > 0) {
      steps.push({ name: 'Skills', skills: directSkills })
    }
  }

  // PoB saves an ID, which need not match the order after rearranging sets.
  // The sheet defaults to the first step for unlabelled alternatives.
  const activeId = skillsNode.attrs.activeSkillSet?.trim()
  if (activeId) {
    const byId = skillSets.findIndex((s) => s.attrs.id?.trim() === activeId)
    const index = byId >= 0 ? byId : Number(activeId) - 1
    if (index > 0 && steps[index]) steps.unshift(...steps.splice(index, 1))
  }
  const totalGroups = (steps[0]?.skills ?? []).filter((g) => g.enabled !== false).length
  return { steps, totalGroups }
}

/* ------------------------------------------------------------------ */
/* Items & Slot Mapping                                                */
/* ------------------------------------------------------------------ */

const POB2_SLOT_MAP: Record<string, GearSlotKey> = {
  'weapon 1': 'Weapon',
  'weapon 2': 'Offhand',
  'weapon 1 swap': 'Weapon2',
  'weapon 2 swap': 'Offhand2',
  helmet: 'Helm',
  'body armour': 'BodyArmour',
  gloves: 'Gloves',
  boots: 'Boots',
  amulet: 'Amulet',
  'ring 1': 'Ring',
  'ring 2': 'Ring2',
  belt: 'Belt',
  'flask 1': 'Flask1',
  'flask 2': 'Flask2',
  'charm 1': 'Charm1',
  'charm 2': 'Charm2',
  'charm 3': 'Charm3'
}

const POB_ITEM_META_RE =
  /^(?:Unique ID|Item Level|Quality|Sockets|LevelReq|Implicits|Armour|ArmourBasePercentile|Evasion|EvasionBasePercentile|EnergyShield|EnergyShieldBasePercentile|Ward|WardBasePercentile|Variant|Selected Variant|Has Alt Variant|Selected Alt Variant|League|Crafted|Prefix|Suffix|Catalyst|CatalystQuality|Cluster Jewel|Radius|Limited to|Charm Slots|Spirit|Block|BlockChance|Physical Damage|Elemental Damage|Chaos Damage|Attacks per Second|Critical Strike Chance|Critical Hit Chance|Weapon Range|Requirements|Requires|Item Class|Note|Rune|Runes):/i

const POB_RARITY_MAP: Record<string, Poe2Rarity> = {
  normal: 'normal',
  magic: 'magic',
  rare: 'rare',
  unique: 'unique',
  relic: 'unique',
  currency: 'currency',
  gem: 'gem',
  quest: 'quest'
}

function parseSocketsValue(raw: string): number {
  const trimmed = raw.trim()
  if (!trimmed) return 0
  if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10)
  let count = 0
  for (const tok of trimmed.split(/[\s-]+/)) {
    if (/^[SRGBWAO]$/i.test(tok)) count++
  }
  return count
}

function stripPobModTags(line: string): { text: string; tags: Set<string>; variants?: number[] } {
  const tags = new Set<string>()
  let variants: number[] | undefined
  let text = line.trim()

  while (text.startsWith('{')) {
    const end = text.indexOf('}')
    if (end < 0) break
    const token = text.slice(1, end).trim()
    text = text.slice(end + 1).trim()
    const lower = token.toLowerCase()
    if (lower.startsWith('variant:')) {
      variants = lower
        .slice(8)
        .split(',')
        .map((v) => Number.parseInt(v.trim(), 10))
        .filter((n) => Number.isFinite(n))
    } else if (
      lower === 'crafted' ||
      lower === 'fractured' ||
      lower === 'enchant' ||
      lower === 'rune' ||
      lower === 'implicit' ||
      lower === 'desecrated'
    ) {
      tags.add(lower)
    }
  }

  return { text, tags, variants }
}

function parsePobItemText(rawText: string, id: string): Poe2PlannerItem | null {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return null

  // 1. If item contains PoE 2 clipboard dividers (`------`), reuse parsePoe2Clipboard directly
  if (/^-{6,}$/m.test(normalized)) {
    const parsed = parsePoe2Clipboard(normalized)
    if (parsed && parsed.kind === 'equipment') {
      const item: Poe2PlannerItem = {
        id,
        rarity: parsed.rarity,
        name: parsed.name,
        base: parsed.baseType,
        ...(parsed.rarity === 'unique' ? { unique: parsed.name } : {}),
        ...(parsed.ilvl !== undefined ? { ilvl: parsed.ilvl } : {}),
        ...(parsed.quality !== undefined ? { quality: parsed.quality } : {}),
        ...(parsed.corrupted ? { corrupted: true } : {}),
        implicits: parsed.implicits,
        explicits: [...parsed.fractured, ...parsed.desecrated, ...parsed.explicits],
        enchants: parsed.enchants,
        ...(parsed.anoint ? { anoint: parsed.anoint } : {}),
        ...(parsed.runes.length > 0 ? { runes: parsed.runes } : {}),
        ...(parsed.sockets > 0 ? { socketCount: parsed.sockets } : {})
      }
      return item
    }
  }

  // 2. Standard Path of Building `<Item>` format (uses `Implicits: N` instead of `--------`)
  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length === 0) return null

  let idx = 0
  let rarity: Poe2Rarity = 'rare'
  if (/^Item Class:/i.test(lines[idx])) idx++
  const rarityMatch = /^Rarity:\s*(.+)$/i.exec(lines[idx] ?? '')
  if (rarityMatch) {
    rarity = POB_RARITY_MAP[rarityMatch[1].trim().toLowerCase()] ?? 'rare'
    idx++
  }

  const headerLines: string[] = []
  while (idx < lines.length && headerLines.length < 2 && !POB_ITEM_META_RE.test(lines[idx])) {
    headerLines.push(lines[idx])
    idx++
    if (rarity === 'normal' || rarity === 'magic') break
  }
  if (headerLines.length === 0) return null

  const name = headerLines[0]
  const base = headerLines[1] ?? headerLines[0]

  let ilvl: number | undefined
  let quality: number | undefined
  let socketCount = 0
  let corrupted = false
  let implicitCount = 0
  let sawImplicitsHeader = false
  let selectedVariant: number | undefined

  const implicits: string[] = []
  const explicits: string[] = []
  const enchants: string[] = []
  const runeNames: string[] = []
  const runeEffects: Array<{ rune: string; effect: string }> = []

  for (; idx < lines.length; idx++) {
    const line = lines[idx]

    if (/^Corrupted$/i.test(line)) {
      corrupted = true
      continue
    }
    if (/^(?:Mirrored|Unidentified|Split|Foil Unique)$/i.test(line)) {
      continue
    }

    if (!sawImplicitsHeader) {
      const svMatch = /^Selected Variant:\s*(\d+)/i.exec(line)
      if (svMatch) {
        selectedVariant = Number.parseInt(svMatch[1], 10)
        continue
      }
      const ilvlMatch = /^Item Level:\s*(\d+)/i.exec(line)
      if (ilvlMatch) {
        ilvl = Number.parseInt(ilvlMatch[1], 10)
        continue
      }
      const qualMatch = /^Quality:\s*\+?(\d+)/i.exec(line)
      if (qualMatch) {
        quality = Number.parseInt(qualMatch[1], 10)
        continue
      }
      const sockMatch = /^Sockets:\s*(.+)$/i.exec(line)
      if (sockMatch) {
        socketCount = Math.max(socketCount, parseSocketsValue(sockMatch[1]))
        continue
      }
      const runeMeta = /^Runes?:\s*(.+)$/i.exec(line)
      if (runeMeta) {
        for (const r of runeMeta[1].split(',').map((x) => x.trim()).filter(Boolean)) {
          runeNames.push(r)
        }
        continue
      }
      const impMatch = /^Implicits:\s*(\d+)/i.exec(line)
      if (impMatch) {
        implicitCount = Number.parseInt(impMatch[1], 10)
        sawImplicitsHeader = true
        continue
      }
      if (POB_ITEM_META_RE.test(line)) continue
    }

    const { text, tags, variants } = stripPobModTags(line)
    if (!text) continue
    if (variants && selectedVariant !== undefined && !variants.includes(selectedVariant)) continue

    const isEnchant = tags.has('enchant') || /^Allocates\s+/i.test(text)
    const isRune = tags.has('rune')

    if (sawImplicitsHeader && implicitCount > 0) {
      implicitCount--
      if (isEnchant) enchants.push(text)
      else if (isRune) {
        if (/\b(?:Rune|Soul Core|Talisman|Idol)\b/i.test(text) && !/^[+-]?\d/.test(text)) runeNames.push(text)
        else runeEffects.push({ rune: 'Socketed Rune', effect: text })
      } else {
        implicits.push(text)
      }
      continue
    }

    if (isEnchant) enchants.push(text)
    else if (isRune) {
      if (/\b(?:Rune|Soul Core|Talisman|Idol)\b/i.test(text) && !/^[+-]?\d/.test(text)) runeNames.push(text)
      else runeEffects.push({ rune: 'Socketed Rune', effect: text })
    } else {
      explicits.push(text)
    }
  }

  let anoint: string | undefined
  for (const e of enchants) {
    const m = /^Allocates\s+(.+)$/i.exec(e)
    if (m) {
      anoint = m[1].trim()
      break
    }
  }

  const item: Poe2PlannerItem = {
    id,
    rarity,
    name,
    base,
    ...(rarity === 'unique' ? { unique: name } : {}),
    ...(ilvl !== undefined ? { ilvl } : {}),
    ...(quality !== undefined ? { quality } : {}),
    ...(corrupted ? { corrupted: true } : {}),
    implicits,
    explicits,
    enchants,
    ...(anoint ? { anoint } : {}),
    ...(runeNames.length > 0 ? { runes: runeNames } : {}),
    ...(runeEffects.length > 0 ? { sockets: runeEffects } : {}),
    ...(socketCount > 0 ? { socketCount } : {})
  }
  return item
}

function parseItems(itemsNode: XmlNode | undefined): {
  itemsMap: Record<string, Poe2PlannerItem>
  equipmentVariants: Poe2PlannerEquipmentVariantRaw[]
  activeEquipIndex: number
  slottedCount: number
} {
  const itemsMap: Record<string, Poe2PlannerItem> = {}
  if (!itemsNode) return { itemsMap, equipmentVariants: [], activeEquipIndex: 0, slottedCount: 0 }

  for (const itemNode of findChildren(itemsNode, 'Item')) {
    const id = itemNode.attrs.id?.trim()
    if (!id) continue
    const parsed = parsePobItemText(itemNode.text, id)
    if (parsed) itemsMap[id] = parsed
  }

  const mapSlots = (slotNodes: XmlNode[]): Record<string, string> => {
    const refs: Record<string, string> = {}
    for (const slot of slotNodes) {
      const rawName = slot.attrs.name?.trim().toLowerCase() ?? ''
      const itemId = slot.attrs.itemId?.trim() ?? ''
      if (!rawName || !itemId || itemId === '0' || !itemsMap[itemId]) continue
      const mapped = POB2_SLOT_MAP[rawName]
      if (mapped) refs[mapped] = itemId
    }
    return refs
  }

  const itemSets = findChildren(itemsNode, 'ItemSet')
  const equipmentVariants: Poe2PlannerEquipmentVariantRaw[] = []

  if (itemSets.length > 0) {
    itemSets.forEach((setNode, idx) => {
      const name = setNode.attrs.title?.trim() || `Gear Set ${idx + 1}`
      equipmentVariants.push({ name, items: mapSlots(findChildren(setNode, 'Slot')) })
    })
  } else {
    const directRefs = mapSlots(findChildren(itemsNode, 'Slot'))
    if (Object.keys(directRefs).length > 0) {
      equipmentVariants.push({ name: 'Equipped', items: directRefs })
    }
  }

  const rawActiveId = itemsNode.attrs.activeItemSet?.trim()
  let activeEquipIndex = 0
  if (rawActiveId && itemSets.length > 0) {
    const byId = itemSets.findIndex((s) => s.attrs.id?.trim() === rawActiveId)
    if (byId >= 0) activeEquipIndex = byId
    else {
      const n = Number.parseInt(rawActiveId, 10)
      if (Number.isFinite(n) && n >= 1 && n <= equipmentVariants.length) activeEquipIndex = n - 1
    }
  }

  const activeItems = equipmentVariants[activeEquipIndex]?.items ?? {}
  return {
    itemsMap,
    equipmentVariants,
    activeEquipIndex,
    slottedCount: Object.keys(activeItems).length
  }
}

/* ------------------------------------------------------------------ */
/* Step 2: Build Full GuideDoc from PoB2 XML                           */
/* ------------------------------------------------------------------ */

export function parsePob2Xml(
  xml: string,
  opts?: {
    titleFallback?: string
    lookup?: GameDataLookup
    treeData?: unknown
    now?: number
  }
): Pob2ImportResult {
  const cleanXml = decodePob2Code(xml)
  const parsedRoot = parseXml(cleanXml)
  const pobNode = parsedRoot.children.find((c) => /^PathOfBuilding2?$/i.test(c.tag))
  if (!pobNode) {
    throw new Error('Could not find a <PathOfBuilding> root element in this XML.')
  }

  const warnings: string[] = []
  const buildNode = findChild(pobNode, 'Build')
  const notesNode = findChild(pobNode, 'Notes')
  const treeNode = findChild(pobNode, 'Tree')
  const skillsNode = findChild(pobNode, 'Skills')
  const itemsNode = findChild(pobNode, 'Items')
  if (!buildNode && !treeNode && !skillsNode && !itemsNode) {
    throw new Error('No build, tree, skills, or items found in this PoB2 XML.')
  }

  const rawClass = buildNode?.attrs.className?.trim()
  const rawAsc = buildNode?.attrs.ascendClassName?.trim()
  const rawLevel = Number.parseInt(buildNode?.attrs.level ?? '', 10)
  const rawMainGroup = Number.parseInt(buildNode?.attrs.mainSocketGroup ?? '', 10)
  const level = Number.isFinite(rawLevel) && rawLevel >= 1 && rawLevel <= 100 ? rawLevel : 1

  const resolvedAsc = resolvePoe2Ascendancy(
    rawAsc && rawAsc.toLowerCase() !== 'none' ? rawAsc : rawClass
  )
  const className =
    rawClass && rawClass.toLowerCase() !== 'none'
      ? resolvedAsc.className !== 'Unknown'
        ? resolvedAsc.className
        : rawClass
      : resolvedAsc.className !== 'Unknown'
        ? resolvedAsc.className
        : undefined
  const ascendancy =
    rawAsc && rawAsc.toLowerCase() !== 'none' ? resolvedAsc.ascendancy ?? rawAsc : resolvedAsc.ascendancy

  const { specs, activeSpecIndex } = parseSpecs(treeNode, warnings)
  const { steps: skillSteps, totalGroups: skillGroupCount } = parseSkills(skillsNode, opts?.lookup)
  const { itemsMap, equipmentVariants, activeEquipIndex, slottedCount } = parseItems(itemsNode)

  const notesSummary = notesNode?.text.replace(/\r\n?/g, '\n').trim() || undefined

  const makeEquipment = (specTitle: string): Poe2PlannerVariant['equipment'] => {
    if (equipmentVariants.length === 0) return { variants: [], active: 0 }
    const matchingIdx = equipmentVariants.findIndex(
      (v) => v.name && v.name.toLowerCase() === specTitle.toLowerCase()
    )
    return {
      variants: equipmentVariants,
      active: matchingIdx >= 0 ? matchingIdx : activeEquipIndex
    }
  }

  const profiles: Poe2PlannerVariant[] =
    specs.length > 0
      ? specs.map((spec) => {
          const specInfo = opts?.lookup?.ascendancyLabel(spec.ascendancy) ?? resolvePoe2Ascendancy(spec.ascendancy)
          const specAsc = specInfo.ascendancy ??
            (spec.ascendancy && spec.ascendancy.toLowerCase() !== 'none' ? spec.ascendancy : ascendancy)
          const passiveVar: Poe2PlannerPassiveVariantRaw = {
            name: spec.title,
            history: spec.history,
            ...(Object.keys(spec.attributes).length > 0 ? { attributes: spec.attributes } : {}),
            ...(Object.keys(spec.jewels).length > 0 ? { jewels: spec.jewels } : {})
          }
          return {
            name: spec.title,
            class: specInfo.ascendancy ? specInfo.className : className,
            ascendancy: specAsc,
            level,
            passives: { variants: [passiveVar], active: 0 },
            skills: { steps: skillSteps },
            equipment: makeEquipment(spec.title),
            ...(notesSummary ? { notes: { summary: notesSummary } } : {})
          }
        })
      : [
          {
            name: 'PoB2 Build',
            class: className,
            ascendancy,
            level,
            passives: { variants: [], active: 0 },
            skills: { steps: skillSteps },
            equipment: { variants: equipmentVariants, active: activeEquipIndex },
            ...(notesSummary ? { notes: { summary: notesSummary } } : {})
          }
        ]

  const primaryPassives = specs[activeSpecIndex]?.nodeCount ?? 0
  if (primaryPassives === 0 && skillGroupCount === 0 && slottedCount === 0) {
    warnings.push('This PoB2 import had no passives, skills, or equipped items.')
  }

  const fallbackTitle = opts?.titleFallback?.trim()
  const activeSpecTitle = specs[activeSpecIndex]?.title
  const activeStepSkills = skillSteps[0]?.skills ?? []
  const mainGroup =
    Number.isFinite(rawMainGroup) && rawMainGroup >= 1 && rawMainGroup <= activeStepSkills.length
      ? activeStepSkills[rawMainGroup - 1]
      : activeStepSkills[0]
  const firstGem = mainGroup?.gems?.[0]
  const mainSkillName =
    typeof firstGem === 'object' && firstGem && typeof firstGem.name === 'string'
      ? firstGem.name.trim()
      : ''
  const generatedTitle = [
    mainSkillName,
    ascendancy || className || 'Exile',
    activeSpecTitle && !/^Tree \d+$/i.test(activeSpecTitle) && activeSpecTitle !== 'Default'
      ? `— ${activeSpecTitle}`
      : mainSkillName
        ? '(PoB2)'
        : `Lv ${level} (PoB2)`
  ]
    .filter(Boolean)
    .join(' ')
  const title = fallbackTitle || generatedTitle

  const hash = createHash('sha256').update(cleanXml).digest('hex').slice(0, 24)
  const key = `pob2:${hash}`
  const capturedAt = opts?.now ?? Date.now()
  const tags = Array.from(new Set(['PoB2', className, ascendancy].filter((t): t is string => Boolean(t))))

  const doc: GuideDoc = {
    key,
    url: '',
    title,
    className,
    ascendancy,
    tags,
    toc: [],
    defaultVariant: Math.max(0, Math.min(profiles.length - 1, activeSpecIndex)),
    capturedAt,
    source: 'import',
    profile: {
      id: '',
      name: title,
      class: className,
      ascendancy,
      data: {
        profiles,
        items: itemsMap,
        activeProfile: Math.max(0, Math.min(profiles.length - 1, activeSpecIndex))
      }
    }
  }

  return {
    doc,
    warnings,
    stats: {
      passives: primaryPassives,
      skills: skillGroupCount,
      items: slottedCount
    }
  }
}

/* ------------------------------------------------------------------ */
/* Local Path of Building (PoE2) Builds Folder Discovery               */
/* ------------------------------------------------------------------ */

export function getDefaultPob2BuildDirs(opts?: {
  documentsDir?: string
  homeDir?: string
}): string[] {
  const home = opts?.homeDir ?? homedir()
  const candidates = [
    opts?.documentsDir ? join(opts.documentsDir, 'Path of Building (PoE2)', 'Builds') : '',
    join(home, 'Documents', 'Path of Building (PoE2)', 'Builds'),
    join(home, 'OneDrive', 'Documents', 'Path of Building (PoE2)', 'Builds')
  ].filter(Boolean)

  const seen = new Set<string>()
  const unique: string[] = []
  for (const dir of candidates) {
    const resolved = resolve(dir)
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(resolved)
  }
  return unique
}

export function listLocalPob2Builds(dirs?: string[]): LocalPob2BuildEntry[] {
  const roots = dirs ?? getDefaultPob2BuildDirs()
  const results: LocalPob2BuildEntry[] = []
  const seenPaths = new Set<string>()

  const pushXml = (filePath: string, displayName: string): void => {
    if (results.length >= MAX_LOCAL_BUILDS) return
    const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath
    if (seenPaths.has(key)) return
    try {
      const st = lstatSync(filePath)
      if (!st.isFile() || st.size > MAX_POB2_XML_BYTES) return
      seenPaths.add(key)
      results.push({
        name: displayName,
        path: filePath,
        modifiedAt: Math.round(st.mtimeMs)
      })
    } catch {
      /* unreadable file */
    }
  }

  for (const rootDir of roots) {
    if (results.length >= MAX_LOCAL_BUILDS) break
    let entries: import('node:fs').Dirent[]
    try {
      const rootStat = lstatSync(rootDir)
      if (!rootStat.isDirectory()) continue
      entries = readdirSync(rootDir, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (results.length >= MAX_LOCAL_BUILDS) break
      if (entry.isSymbolicLink()) continue
      const fullPath = join(rootDir, entry.name)
      if (entry.isFile() && /\.xml$/i.test(entry.name)) {
        pushXml(fullPath, basename(entry.name, '.xml').replace(/\.xml$/i, ''))
      } else if (entry.isDirectory()) {
        // Depth 1 subfolder scan
        let subEntries: import('node:fs').Dirent[]
        try {
          subEntries = readdirSync(fullPath, { withFileTypes: true })
        } catch {
          continue
        }
        for (const sub of subEntries) {
          if (results.length >= MAX_LOCAL_BUILDS) break
          if (sub.isSymbolicLink() || !sub.isFile() || !/\.xml$/i.test(sub.name)) continue
          const subPath = join(fullPath, sub.name)
          const label = `${entry.name} / ${sub.name.replace(/\.xml$/i, '')}`
          pushXml(subPath, label)
        }
      }
    }
  }

  results.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name))
  return results
}

/** Validate that a file path is a regular `.xml` file strictly inside one of the discovered PoB2 build directories. */
export function isAllowedPob2FilePath(filePath: string, dirs?: string[]): boolean {
  if (typeof filePath !== 'string' || !filePath.trim() || !/\.xml$/i.test(filePath.trim())) {
    return false
  }
  const roots = dirs ?? getDefaultPob2BuildDirs()
  let realTarget: string
  try {
    const st = lstatSync(filePath)
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_POB2_XML_BYTES) return false
    realTarget = realpathSync(filePath)
  } catch {
    return false
  }

  const targetCmp = process.platform === 'win32' ? realTarget.toLowerCase() : realTarget
  for (const dir of roots) {
    let realRoot: string
    try {
      realRoot = realpathSync(dir)
    } catch {
      continue
    }
    const rootCmp = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot
    const rel = relative(rootCmp, targetCmp)
    if (rel && !isAbsolute(rel) && !rel.startsWith('..') && !rel.includes(`..${sep}`)) {
      // Also enforce non-recursive + 1 subfolder depth max (at most 1 path separator)
      const depth = rel.split(/[\\/]/).length - 1
      if (depth >= 0 && depth <= 1) return true
    }
  }
  return false
}
