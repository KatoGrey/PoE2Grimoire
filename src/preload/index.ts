import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { InvokeName, Poe2Bridge, Pushes, RendererPage } from '@shared/ipc'

const INVOKE_ALLOW: Record<InvokeName, true> = {
  'state:get': true,
  'ui:fullscreen': true,
  'economy:exchange': true,
  'economy:explore': true,
  'trade:open': true,
  'checks:clear': true,
  'checks:paste': true,
  'checks:exchange':true,
  'inlay:practice':true,
  'inlay:sample':true,
  'checks:craft':true,
  'checks:open':true,
  'checks:hold':true,
  'planner:local':true,
  'planner:preview':true,
  'planner:folder':true,
  'cloud:bind':true,
  'planner:import':true,
  'planner:cloud':true,
  'library:marker':true,
  'planner:save':true,
  'planner:copy':true,
  'library:points':true,
  'journey:pick': true,
  'journey:reset': true,
  'journey:logDrop': true,
  'journey:removeDrop': true,
  'journey:clearDrops': true,
  'pob2:import': true,
  'pob2:listLocal': true,
  'pob2:importFile': true,
  'share:exportBuild': true,
  'share:importBuild': true,
  'ui:tab': true,
  'ui:buildSubTab': true,
  'ui:keyboard': true,
  'ui:pause': true,
  'ui:toggle': true,
  'ui:hidden': true,
  'ui:mode': true,
  'ui:bounds': true,
  'ui:minimize': true,
  'ui:wide': true,
  'ui:getBounds': true,
  'ui:hover': true,
  'hunt:set': true,
  'settings:patch': true,
  'layout:apply': true,
  'library:addUrl': true,
  'library:addCurrent': true,
  'library:open': true,
  'library:openSection': true,
  'library:remove': true,
  'library:undoRemove': true,
  'library:rename': true,
  'library:reorder': true,
  'library:variant': true,
  'library:skillStep': true,
  'library:follow': true,
  'library:toggleGear': true,
  'library:toggleQuest': true,
  'library:notes': true,
  'library:refresh': true,
  'library:export': true,
  'library:import': true,
  'library:restore': true,
  'library:cancelRestore': true,
  toggleGemChecked: true,
  equipCopiedItem: true,
  syncEe2Config: true,
  dismissBubble: true,
  openBuildSection: true,
  'build:get': true,
  'build:tree': true,
  'build:diff': true,
  'character:patch': true,
  'character:unequip': true,
  'companion:toggle': true,
  'companion:close': true,
  'companion:setStep': true,
  'companion:setMode': true,
  'companion:size': true,
  'inlay:toggle': true,
  'bubble:size': true,
  'pins:set': true,
  'pins:add': true,
  'hud:lock': true,
  'hud:toggle': true,
  'hud:height': true,
  'web:slot': true,
  'web:navigate': true,
  'web:nav': true,
  'web:section': true,
  'web:state': true,
  lookup: true,
  'reference:get': true,
  'gamedata:refresh': true,
  'app:copy': true,
  'app:openExternal': true,
  'updater:check': true,
  'updater:download': true,
  'updater:cancel': true,
  'updater:install': true,
  'updater:dismiss': true,

  'app:quit': true
}

const PUSH_ALLOW: Record<keyof Pushes, true> = {
  state: true,
  web: true,
  toast: true,
  command: true,
  hudRoom: true,
  'hud:update': true,
  'companion:update': true,
  'companion:inspect': true,
  'companion:room': true,
  'bubble:update': true
}

function detectPage(): RendererPage {
  const path = location.pathname.toLowerCase()
  if (path.includes('companion')) return 'companion'
  if (path.includes('bubble')) return 'bubble'
  if (path.includes('hud')) return 'hud'
  return 'codex'
}

const bridge: Poe2Bridge = {
  page: detectPage(),
  invoke(name: InvokeName, ...args: unknown[]) {
    if (!Object.prototype.hasOwnProperty.call(INVOKE_ALLOW, name)) {
      return Promise.reject(new Error(`Unknown invoke channel: ${String(name)}`))
    }
    return ipcRenderer.invoke('g:' + name, ...args)
  },
  on(channel, cb) {
    if (!Object.prototype.hasOwnProperty.call(PUSH_ALLOW, channel)) {
      throw new Error(`Unknown push channel: ${String(channel)}`)
    }
    const listener = (_e: IpcRendererEvent, payload: unknown): void => cb(payload as never)
    ipcRenderer.on('p:' + channel, listener)
    return () => ipcRenderer.removeListener('p:' + channel, listener)
  }
} as Poe2Bridge

contextBridge.exposeInMainWorld('poe2', bridge)
