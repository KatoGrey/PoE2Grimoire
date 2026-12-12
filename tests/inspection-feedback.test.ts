import { expect, it } from 'vitest'
import { inlayPosition, intersection } from '../src/main/live/hover'
import { normalizeSettings } from '../src/main/settings'
import { diagnostic, feedback, streamChecklist } from '../src/shared/inspection'

it('keeps a display preference only when that side is clear of other UI on an offset monitor', () => {
  const cursor={x:-700,y:405}, area={x:-1400,y:0,width:1400,height:900}
  const size={width:330,height:250}, tip={x:-760,y:270,width:240,height:320}
  const left=inlayPosition(cursor,area,size,tip,[],'left')
  const right=inlayPosition(cursor,area,size,tip,[],'right')
  expect(left.x+left.width).toBeLessThanOrEqual(-760)
  expect(right.x).toBeGreaterThanOrEqual(-520)
  const avoid={x:-1400,y:0,width:640,height:900}
  const alternate=inlayPosition(cursor,area,size,tip,[avoid],'left')
  expect(intersection(avoid,alternate).width).toEqual(0)
  expect(intersection(tip,alternate).width).toEqual(0)
})
it('drops invalid displays and limits extra streaming delay',()=>{
  const s=normalizeSettings({inlay:{streamDelay:9999, sides:{'-42':'left','1':'bottom','bad':'right'}}})
  expect(normalizeSettings({colorAid:true}).colorAid).toBe(true)
  expect(normalizeSettings({colorAid:'false'}).colorAid).toBe(false)
  expect(s.inlay.sides).toEqual({'-42':'left'})
  expect(s.inlay.streamDelay).toBe(1000)
  expect(normalizeSettings({}).inlay.streamDelay).toBe(0)
})
it('separates no legible text from unknown labels, a cached hover, and a match',()=>{
  expect(feedback(0,0,0,false)).toContain('No readable')
  expect(feedback(4,2,0,false)).toContain('No match')
  expect(feedback(4,0,3,false)).toContain('3 labels')
  expect(feedback(4,1,0,true)).toContain('Matched')
})
it('distinguishes a local OCR sample from a linked and focused stream',()=>{
  expect(diagnostic(['Divine Orb','VIPER STRIKE'])).toBe('ready')
  expect(diagnostic(['Divine Orb'])).toBe('partial')
  expect(diagnostic(['Dolbe Orbit'])).toBe('failed')
  expect(streamChecklist('browser','candidate',false,true).action).toBe('link')
  expect(streamChecklist('desktop','bound',false,true).action).toBe('focus')
  expect(streamChecklist('browser','bound',true,false).action).toBe('enable')
  expect(streamChecklist('browser','bound',true,true).action).toBe('read')
})
