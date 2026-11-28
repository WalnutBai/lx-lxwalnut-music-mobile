import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { decideHomePageAction } = require(
  '../../.tmp/autotest/src/screens/Home/Vertical/localMusicPageState.js'
)

const PAGE = 'nav_local_music'

test('停在本地音乐页时切主题 → 不能卸载（否则整页空白）', () => {
  assert.equal(
    decideHomePageAction({ event: 'themeUpdated', pageId: PAGE, navActiveId: PAGE }),
    'ignore'
  )
})

test('不在本地音乐页时切主题 → 卸载，等下次进入重建', () => {
  assert.equal(
    decideHomePageAction({ event: 'themeUpdated', pageId: PAGE, navActiveId: 'nav_search' }),
    'hide'
  )
})

test('停在本地音乐页时切语言 → 用重建代替卸载（文案要刷新）', () => {
  assert.equal(
    decideHomePageAction({ event: 'languageChanged', pageId: PAGE, navActiveId: PAGE }),
    'remount'
  )
})

test('不在本地音乐页时切语言 → 卸载', () => {
  assert.equal(
    decideHomePageAction({ event: 'languageChanged', pageId: PAGE, navActiveId: 'nav_search' }),
    'hide'
  )
})

test('navActiveIdUpdated 指向本页 → 恢复显示（含抽屉点当前页的自愈广播）', () => {
  assert.equal(
    decideHomePageAction({
      event: 'navActiveIdUpdated',
      pageId: PAGE,
      navActiveId: PAGE,
      targetId: PAGE,
    }),
    'show'
  )
  assert.equal(
    decideHomePageAction({
      event: 'navActiveIdUpdated',
      pageId: PAGE,
      navActiveId: PAGE,
      targetId: 'nav_search',
    }),
    'ignore'
  )
})
