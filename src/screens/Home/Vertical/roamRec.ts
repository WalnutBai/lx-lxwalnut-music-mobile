import { getData, saveData } from '@/plugins/storage'

export interface RoamSelection {
  mode: string
  submode: string
}

export interface RoamOption {
  label: string
  mode: string
  submode?: string
}

export interface RoamGroup {
  name: string
  options: RoamOption[]
}

const STORAGE_KEY = 'roamRecSettings'

const scene = (label: string, submode: string): RoamOption => ({
  label,
  mode: 'SCENE_RCMD',
  submode,
})

export const ROAM_GROUPS: RoamGroup[] = [
  {
    name: '模式',
    options: [
      { label: '默认', mode: 'DEFAULT' },
      { label: '熟悉', mode: 'FAMILIAR' },
      { label: '探索', mode: 'EXPLORE' },
      { label: '拼图', mode: 'PUZZLE_MODE_RCMD' },
    ],
  },
  {
    name: '心情',
    options: [
      scene('伤感', 'NIGHT_EMO'),
      scene('欢快', 'CHEERFUL'),
      scene('抒情', 'LYRICAL'),
      scene('治愈', 'CURE'),
      scene('情歌', 'SWEET'),
      scene('放松', 'RELAX'),
      scene('励志', 'INSPIRATIONAL'),
    ],
  },
  {
    name: '生活',
    options: [
      scene('运动', 'EXERCISE'),
      scene('专注', 'FOCUS'),
      scene('助眠', 'SLEEP_HELP'),
      scene('雨天', 'RAINY'),
      scene('游戏', 'GAMES'),
      scene('出行', 'COMMUTE'),
      scene('洗澡', 'TAKE_SHOWER'),
      scene('咖啡馆', 'COFFEE_SHOP'),
      scene('舞蹈', 'DANCE'),
    ],
  },
  {
    name: '曲风',
    options: [
      scene('R&B', 'RHYTHM_BLUES'),
      scene('说唱', 'RAP'),
      scene('K-Pop', 'K_POP'),
      scene('宝藏原创', 'ORIGINAL_MUSICIAL'),
      scene('电音', 'ELECTRONIC'),
      scene('摇滚', 'ROCK'),
      scene('慢摇DJ', 'MANYAO'),
      scene('经典', 'JINGDIAN'),
      scene('轻音乐', 'LIGHT'),
      scene('国风', 'GUOFENG'),
      scene('民谣', 'FOLK'),
      scene('二次元', 'ACG'),
      scene('古典', 'GUDIAN'),
      scene('爵士', 'JAZZ'),
      scene('全球', 'GLOBAL'),
      scene('法语', 'FRANCH'),
      scene('蓝调', 'BLUE'),
      scene('拉丁', 'LATIN'),
      scene('放克', 'PUNK'),
      scene('乡村乐', 'COUNTRY'),
      scene('音乐剧', 'MUSICAL'),
      scene('影视', 'YINGSHI'),
    ],
  },
  {
    name: '语种',
    options: [
      scene('华语', 'CHINESE'),
      scene('欧美', 'ENGLISH'),
      scene('粤语', 'YUEYU'),
      scene('日语', 'JAPANESE'),
    ],
  },
]

const ALL_OPTIONS = ROAM_GROUPS.flatMap((group) => group.options)

const SCENE_OPTIONS = ALL_OPTIONS.filter((option) => option.submode)

export const DEFAULT_ROAM: RoamSelection = { mode: 'DEFAULT', submode: '' }

export const roamLabelOf = (selection: RoamSelection): string => {
  const submode = selection.submode ?? ''
  const option =
    ALL_OPTIONS.find(
      (item) => item.mode === selection.mode && (item.submode ?? '') === submode
    ) ?? (submode ? SCENE_OPTIONS.find((item) => item.submode === submode) : undefined)
  return option?.label ?? '默认'
}

export const randomRoamSelection = (): RoamSelection => {
  const option = SCENE_OPTIONS[Math.floor(Math.random() * SCENE_OPTIONS.length)]
  return { mode: option.mode, submode: option.submode ?? '' }
}

export const normalizeRoamSelection = (data?: Partial<RoamSelection> | null): RoamSelection => {
  if (!data || typeof data.mode !== 'string') return DEFAULT_ROAM
  const submode = typeof data.submode === 'string' ? data.submode : ''
  const exists = ALL_OPTIONS.some(
    (item) => item.mode === data.mode && (item.submode ?? '') === submode
  )
  return exists ? { mode: data.mode, submode } : DEFAULT_ROAM
}

export const loadRoamSelection = async (): Promise<RoamSelection | null> => {
  try {
    const data = await getData<RoamSelection>(STORAGE_KEY)
    if (!data) return null
    return normalizeRoamSelection(data)
  } catch {
    return null
  }
}

export const saveRoamSelection = async (selection: RoamSelection): Promise<void> => {
  await saveData(STORAGE_KEY, selection)
}
