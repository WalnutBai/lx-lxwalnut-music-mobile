import { getData, saveData } from '@/plugins/storage'

export interface StylizedSelection {
  categoryId: number
  tagIds: number[]
}

interface StylizedCategory {
  categoryId: number
  single: boolean
  tags: Record<string, number>
}

const STORAGE_KEY = 'stylizedRecSettings'

export const STYLIZED_CATEGORIES: Record<string, StylizedCategory> = {
  曲风: {
    categoryId: 1000,
    single: false,
    tags: {
      '嘻哈/说唱': 10005,
      电音: 10004,
      民谣: 10010,
      华语流行: 10001,
      轻音乐: 10017,
      国风: 10016,
      欧美流行: 10002,
      'R&B': 10013,
      二次元: 10015,
      DJ慢摇: 10018,
      韩系流行: 10019,
      日系流行: 10020,
      摇滚: 10021,
      金属: 10022,
      爵士: 10008,
      古典: 10009,
      雷鬼: 10023,
      蓝调: 10024,
      乡村: 10011,
      新世纪: 10007,
      独立: 10012,
    },
  },
  语种: {
    categoryId: 2000,
    single: false,
    tags: {
      华语: 20001,
      英语: 20002,
      日语: 20003,
      韩语: 20004,
      粤语: 20005,
      纯音乐: 20006,
      西班牙语: 20007,
      俄语: 20008,
      法语: 20009,
      泰语: 20010,
      闽南语: 20011,
    },
  },
  情感: {
    categoryId: 3000,
    single: true,
    tags: {
      伤感: 30001,
      放松: 30002,
      抒情: 30008,
      欢快: 30004,
      浪漫: 30005,
      兴奋: 30009,
      思念: 30010,
      治愈: 30011,
    },
  },
  主题: {
    categoryId: 4000,
    single: false,
    tags: {
      偶像: 40001,
      草原: 40002,
      成熟: 40003,
      慢摇: 40004,
    },
  },
  场景: {
    categoryId: 5000,
    single: false,
    tags: {
      学习: 50001,
      助眠: 50002,
      运动: 50003,
      KTV: 50004,
      咖啡厅: 50005,
      夜店: 50006,
      微醺: 50007,
    },
  },
}

export const STYLIZED_CATEGORY_NAMES = Object.keys(STYLIZED_CATEGORIES)

const MAX_TAGS = 5

export const tagLimit = (category: string): number =>
  STYLIZED_CATEGORIES[category].single ? 1 : MAX_TAGS

export const stylizedLabelOf = (selection: StylizedSelection | null): string => {
  if (!selection) return ''
  const category = Object.values(STYLIZED_CATEGORIES).find(
    (item) => item.categoryId === selection.categoryId
  )
  if (!category) return ''
  const names = Object.entries(category.tags)
    .filter(([, id]) => selection.tagIds.includes(id))
    .map(([name]) => name)
  return names.join('/')
}

export const loadStylizedSelection = async (): Promise<StylizedSelection | null> => {
  try {
    const data = await getData<StylizedSelection>(STORAGE_KEY)
    if (!data || typeof data.categoryId !== 'number' || !Array.isArray(data.tagIds)) return null
    return {
      categoryId: data.categoryId,
      tagIds: data.tagIds.filter((id) => typeof id === 'number'),
    }
  } catch {
    return null
  }
}

export const saveStylizedSelection = async (selection: StylizedSelection): Promise<void> => {
  await saveData(STORAGE_KEY, selection)
}
