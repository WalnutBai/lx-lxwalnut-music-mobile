import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const file = (name) => readFileSync(new URL('../../src/' + name, import.meta.url), 'utf8')

test('owned favorites rows show filled hearts before the account likes request completes', () => {
  const detail = file('screens/SonglistDetail/MusicList.tsx')
  const list = file('components/OnlineList/List.tsx')
  const row = file('components/OnlineList/ListItem.tsx')
  assert.match(detail, /!useLocalData\s*&&\s*heartSource\s*&&\s*isOwnFavoriteList\(\s*capturePlaylistAccount\(heartSource\)/)
  assert.match(detail, /favoriteRowsSource=\{favoriteRowsSource\}/)
  assert.match(list, /likedInFavorites=\{favoriteRowsSource === item\.source\}/)
  assert.match(row, /useIsTxLiked\(item, item\.source === 'tx' && likedInFavorites\)/)
  assert.match(row, /const isLiked\s*=\s*item\.source === 'tx'\s*\?\s*isTxLiked\s*:\s*likedInFavorites\s*\|\|/)
  assert.match(row, /name=\{isLiked \? 'love-filled' : 'love'\}/)
})
